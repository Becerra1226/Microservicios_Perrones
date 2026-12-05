const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Error con un código HTTP asociado (el controlador lo responde tal cual)
class ErrorDeCambio extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const leerJson = (valor) => {
  if (valor === null || valor === undefined) return null;
  return typeof valor === "string" ? JSON.parse(valor) : valor;
};

const SELECT_CAMBIO = `
  SELECT c.*, f.codigo AS factura_codigo
  FROM cambios c
  JOIN facturas f ON f.id = c.factura_id`;

async function getById(id) {
  const [filas] = await conection.query(`${SELECT_CAMBIO} WHERE c.id = ?`, [id]);
  return filas[0] || null;
}

async function getByReferencia(referencia) {
  const [filas] = await conection.query(`${SELECT_CAMBIO} WHERE c.referencia = ?`, [referencia]);
  return filas[0] || null;
}

// Filtros opcionales (se combinan con AND): usuarioId, turnoId, facturaId y desde / hasta
// (YYYY-MM-DD, ambas incluidas).
async function listar({ usuarioId, turnoId, facturaId, desde, hasta, limite = 500 }) {
  const condiciones = [];
  const valores = [];

  if (usuarioId !== undefined) {
    condiciones.push("c.usuario_id = ?");
    valores.push(usuarioId);
  }
  if (turnoId !== undefined) {
    condiciones.push("c.turno_id = ?");
    valores.push(turnoId);
  }
  if (facturaId !== undefined) {
    condiciones.push("c.factura_id = ?");
    valores.push(facturaId);
  }
  if (desde !== undefined && hasta !== undefined) {
    condiciones.push("c.creado_en >= ? AND c.creado_en < DATE_ADD(?, INTERVAL 1 DAY)");
    valores.push(desde, hasta);
  }

  const where = condiciones.length > 0 ? `WHERE ${condiciones.join(" AND ")}` : "";
  const [filas] = await conection.query(
    `${SELECT_CAMBIO} ${where} ORDER BY c.id DESC LIMIT ?`,
    [...valores, limite],
  );
  return filas;
}

// Lo que los cambios sumaron (excedentes) menos lo que devolvieron (diferencias) en una factura:
// lo realmente cobrado por la venta es su total más este neto.
async function getNeto(factura_id) {
  const [filas] = await conection.query(
    `SELECT COALESCE(SUM(valor_excedente), 0) - COALESCE(SUM(valor_devuelto), 0) AS neto
     FROM cambios WHERE factura_id = ?`,
    [factura_id],
  );
  return Number(filas[0].neto);
}

// Registra un cambio de producto (todo o nada en la parte de facturación). Dentro de UNA
// transacción, con la factura bloqueada (dos cambios sobre la misma venta quedan en fila):
//   - revisa que la factura siga emitida, sin solicitud pendiente y que el producto no tenga
//     ya una devolución aprobada;
//   - aplicarEnOrdenes() cambia la línea en el MS Órdenes y devuelve los precios;
//   - guarda el cambio con el excedente a cobrar o la diferencia a devolver.
// Si la misma `referencia` ya se registró, devuelve ese cambio (repetido: true) sin tocar nada.
// Si algo falla DESPUÉS de cambiar el pedido, se deja un aviso claro en el log: el cambio
// quedó en órdenes con su referencia y hay que registrarlo a mano.
async function registrar(datos, { aplicarEnOrdenes }) {
  const {
    referencia,
    factura_id,
    detalle_id,
    turno_id,
    usuario_id,
    usuario_nombre,
    motivo,
    metodo_pago,
    maxPesos,
  } = datos;

  const conexion = await conection.getConnection();
  let pedidoCambiado = false;

  try {
    await conexion.beginTransaction();

    const [facturas] = await conexion.query("SELECT * FROM facturas WHERE id = ? FOR UPDATE", [
      factura_id,
    ]);
    const factura = facturas[0];
    if (!factura) throw new ErrorDeCambio(404, "Factura no encontrada");

    const [repetidos] = await conexion.query("SELECT id FROM cambios WHERE referencia = ?", [
      referencia,
    ]);
    if (repetidos.length > 0) {
      await conexion.rollback();
      return { id: Number(repetidos[0].id), repetido: true };
    }

    if (factura.estado !== "EMITIDA") {
      throw new ErrorDeCambio(409, "Esta factura está anulada: no se puede cambiar un producto");
    }

    const [pendientes] = await conexion.query(
      "SELECT COUNT(*) AS n FROM solicitudes WHERE factura_id = ? AND estado = 'PENDIENTE'",
      [factura_id],
    );
    if (Number(pendientes[0].n) > 0) {
      throw new ErrorDeCambio(
        409,
        "Esta venta tiene una solicitud pendiente: espera a que el administrador la resuelva antes de cambiar un producto",
      );
    }

    const [parciales] = await conexion.query(
      `SELECT detalle FROM solicitudes
       WHERE factura_id = ? AND tipo = 'DEVOLUCION_PARCIAL' AND estado = 'APROBADA'`,
      [factura_id],
    );
    for (const fila of parciales) {
      const items = leerJson(fila.detalle)?.items || [];
      if (items.some((it) => Number(it.detalle_id) === Number(detalle_id))) {
        throw new ErrorDeCambio(
          409,
          "De ese producto ya se aprobó una devolución: no se puede cambiar",
        );
      }
    }

    const aplicado = await aplicarEnOrdenes({ factura });
    pedidoCambiado = true;

    const diferencia = Number(aplicado.diferencia);
    const excedente = diferencia > 0 ? diferencia : 0;
    const devuelto = diferencia < 0 ? -diferencia : 0;
    if (excedente > maxPesos || devuelto > maxPesos) {
      throw new ErrorDeCambio(400, "La diferencia del cambio es demasiado grande");
    }

    const detalle = {
      detalle_anterior_id: aplicado.detalle_anterior_id,
      detalle_nuevo_id: aplicado.detalle_nuevo_id,
      anterior: {
        producto_id: aplicado.producto_anterior_id,
        nombre: aplicado.nombre_anterior,
        precio: aplicado.precio_anterior,
      },
      nuevo: {
        producto_id: aplicado.producto_nuevo_id,
        nombre: aplicado.nombre_nuevo,
        precio: aplicado.precio_nuevo,
      },
      cantidad: aplicado.cantidad,
      diferencia,
      estado_antes: aplicado.estado_antes,
      reabierta: Boolean(aplicado.reabierta),
    };

    const [r] = await conexion.query(
      `INSERT INTO cambios
         (referencia, factura_id, orden_id, turno_id, usuario_id, usuario_nombre, motivo, detalle,
          valor_excedente, valor_devuelto, metodo_pago)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        referencia,
        factura_id,
        factura.orden_id,
        turno_id,
        usuario_id,
        usuario_nombre,
        motivo,
        JSON.stringify(detalle),
        excedente,
        devuelto,
        diferencia === 0 ? null : metodo_pago,
      ],
    );

    await conexion.commit();
    return { id: Number(r.insertId), repetido: false, aplicado };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    if (pedidoCambiado) {
      console.error(
        `[CRITICO] El producto de la factura ${factura_id} se cambió en el MS Órdenes pero el cambio ` +
          `no quedó registrado en facturación (referencia ${referencia}). Hay que registrarlo a mano ` +
          `o revisar con scripts/consistencia.sql.`,
        error.message,
      );
    }
    throw error;
  } finally {
    conexion.release();
  }
}

module.exports = {
  getById,
  getByReferencia,
  listar,
  getNeto,
  registrar,
  ErrorDeCambio,
};
