const mysql = require("mysql2/promise");
const { randomBytes } = require("crypto");
const idempotencyModel = require("./idempotencyModel");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

async function getFacturas() {
  // Obtener todas las facturas
  const [facturas] = await conection.query(
    `SELECT *
         FROM facturas
         ORDER BY fecha_facturacion DESC`,
  );

  // Obtener todos los pagos
  const [pagos] = await conection.query(
    `SELECT
            factura_id,
            metodo_pago,
            valor,
            fecha_pago
         FROM pagos`,
  );

  // Agrupar pagos por factura
  const pagosPorFactura = {};

  for (const pago of pagos) {
    if (!pagosPorFactura[pago.factura_id]) {
      pagosPorFactura[pago.factura_id] = [];
    }

    pagosPorFactura[pago.factura_id].push({
      metodo_pago: pago.metodo_pago,
      valor: pago.valor,
      fecha_pago: pago.fecha_pago,
    });
  }

  // Agregar pagos a cada factura
  for (const factura of facturas) {
    factura.pagos = pagosPorFactura[factura.id] || [];
  }

  return facturas;
}

async function getFacturaById(id) {
  // Obtener la factura
  const [facturas] = await conection.query(
    `SELECT * FROM facturas
         WHERE id = ?`,
    [id],
  );

  if (facturas.length === 0) {
    return null;
  }

  const factura = facturas[0];

  // Obtener todos los pagos asociados
  const [pagos] = await conection.query(
    `SELECT
            metodo_pago,
            valor,
            fecha_pago
         FROM pagos
         WHERE factura_id = ?`,
    [id],
  );

  factura.pagos = pagos;

  return factura;
}

async function getFacturaByOrdenId(orden_id) {
  const result = await conection.query(
    "SELECT * FROM facturas WHERE orden_id = ?",
    [orden_id],
  );

  return result[0];
}

// =====================================
// Emitir factura (todo o nada)
// =====================================
// Dentro de UNA transacción guarda: la clave de idempotencia, la factura con su
// código definitivo y todos sus pagos. Si algo falla, no queda nada a medias.
//
// confirmarExterno({ factura_id, codigo }) se ejecuta justo antes de confirmar:
// es el momento de marcar la orden como pagada en el MS Órdenes y devolver la
// respuesta que se guardará para la idempotencia. Si después de eso algo falla
// (por ejemplo el commit), se llama a deshacerExterno() para revertir el pago.
class ClaveDuplicadaError extends Error {}
class OrdenYaFacturadaError extends Error {}

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// Fecha de hoy (YYYY-MM-DD) en la zona horaria de la base de datos (Colombia)
async function getFechaHoy() {
  const [filas] = await conection.query(
    "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoy",
  );
  return filas[0].hoy;
}

// Resumen de ventas con filtros opcionales (todos los que se den se combinan con AND):
//   desde / hasta (YYYY-MM-DD, ambas incluidas), turnoId, usuarioId.
// Devuelve totales, total por método de pago y la lista de facturas (máx. 500).
async function getResumen({ desde, hasta, turnoId, usuarioId }) {
  const condiciones = [];
  const valores = [];

  if (desde !== undefined && hasta !== undefined) {
    condiciones.push(
      "f.fecha_facturacion >= ? AND f.fecha_facturacion < DATE_ADD(?, INTERVAL 1 DAY)",
    );
    valores.push(desde, hasta);
  }
  if (turnoId !== undefined) {
    condiciones.push("f.turno_id = ?");
    valores.push(turnoId);
  }
  if (usuarioId !== undefined) {
    condiciones.push("f.usuario_id = ?");
    valores.push(usuarioId);
  }

  // Sin ningún filtro no se devuelve nada (evita sumar toda la historia por error)
  const where = condiciones.length > 0 ? condiciones.join(" AND ") : "1 = 0";

  const [totales] = await conection.query(
    `SELECT COUNT(*) AS facturas,
            COALESCE(SUM(f.subtotal), 0) AS subtotal,
            COALESCE(SUM(f.propina), 0) AS propinas,
            COALESCE(SUM(f.total), 0) AS total
     FROM facturas f
     WHERE ${where}`,
    valores,
  );

  const [porMetodo] = await conection.query(
    `SELECT p.metodo_pago, COALESCE(SUM(p.valor), 0) AS total, COUNT(*) AS pagos,
            COUNT(DISTINCT p.factura_id) AS facturas
     FROM pagos p
     JOIN facturas f ON f.id = p.factura_id
     WHERE ${where}
     GROUP BY p.metodo_pago
     ORDER BY p.metodo_pago`,
    valores,
  );

  const [lista] = await conection.query(
    `SELECT f.id, f.codigo, f.orden_id, f.subtotal, f.propina, f.total, f.fecha_facturacion
     FROM facturas f
     WHERE ${where}
     ORDER BY f.fecha_facturacion DESC
     LIMIT 500`,
    valores,
  );

  // Cómo se pagó cada factura de la lista (para poder filtrar por método de pago)
  const pagosPorFactura = {};
  if (lista.length > 0) {
    const [pagos] = await conection.query(
      `SELECT factura_id, metodo_pago, valor FROM pagos
       WHERE factura_id IN (?) ORDER BY id`,
      [lista.map((f) => f.id)],
    );
    for (const p of pagos) {
      (pagosPorFactura[p.factura_id] ||= []).push({
        metodo_pago: p.metodo_pago,
        valor: p.valor,
      });
    }
  }
  for (const f of lista) f.pagos = pagosPorFactura[f.id] || [];

  return { totales: totales[0], porMetodo, lista };
}

// Resumen de ventas entre dos fechas (ambas incluidas, formato YYYY-MM-DD)
const getResumenVentas = (desde, hasta) => getResumen({ desde, hasta });

async function emitirFactura(datos, { confirmarExterno, deshacerExterno }) {
  const {
    orden_id,
    turno_id,
    usuario_id,
    subtotal,
    propina,
    total,
    pagos,
    idempotencyKey,
    endpoint,
  } = datos;

  const conexion = await conection.getConnection();
  let externoConfirmado = false;

  try {
    await conexion.beginTransaction();

    // 1. Reservar la clave de idempotencia
    try {
      await idempotencyModel.reservarKey(conexion, idempotencyKey, endpoint);
    } catch (error) {
      if (esDuplicado(error)) throw new ClaveDuplicadaError();
      throw error;
    }

    // 2. Crear la factura (orden_id es único: una orden solo se factura una vez).
    // El código temporal es único y cabe en varchar(20) (4 + 16 caracteres).
    let factura;
    try {
      [factura] = await conexion.query(
        `INSERT INTO facturas
            (orden_id, turno_id, usuario_id, codigo, subtotal, propina, total)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          orden_id,
          turno_id,
          usuario_id,
          `TMP-${randomBytes(8).toString("hex")}`,
          subtotal,
          propina,
          total,
        ],
      );
    } catch (error) {
      if (esDuplicado(error)) throw new OrdenYaFacturadaError();
      throw error;
    }

    const factura_id = factura.insertId;
    const codigo = `FAC-${String(factura_id).padStart(6, "0")}`;

    await conexion.query(`UPDATE facturas SET codigo = ? WHERE id = ?`, [
      codigo,
      factura_id,
    ]);

    // 3. Registrar todos los pagos de una vez
    await conexion.query(
      `INSERT INTO pagos (factura_id, metodo_pago, valor) VALUES ?`,
      [pagos.map((p) => [factura_id, p.metodo_pago, p.valor])],
    );

    // 4. Marcar la orden como pagada (MS Órdenes) antes de confirmar
    const respuesta = await confirmarExterno({ factura_id, codigo });
    externoConfirmado = true;

    // 5. Guardar la respuesta para reintentos y confirmar todo
    await idempotencyModel.guardarRespuesta(conexion, idempotencyKey, respuesta);

    await conexion.commit();

    return respuesta;
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }

    // La orden ya se había marcado como pagada pero la factura no se guardó
    if (externoConfirmado) {
      await deshacerExterno();
    }

    throw error;
  } finally {
    conexion.release();
  }
}

module.exports = {
  getFacturas,
  getFacturaById,
  getFacturaByOrdenId,
  getFechaHoy,
  getResumen,
  getResumenVentas,
  emitirFactura,
  ClaveDuplicadaError,
  OrdenYaFacturadaError,
};
