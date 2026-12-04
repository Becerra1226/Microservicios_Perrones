const mysql = require("mysql2/promise");
const { randomUUID } = require("crypto");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// La mesa ya tiene una orden abierta (lo detecta el índice único mesa_activa)
class MesaOcupadaError extends Error {}

// Se quiso quitar una mesa que todavía tiene un pedido abierto
class MesasOcupadasError extends Error {
  constructor(numeros) {
    super("Hay mesas ocupadas");
    this.numeros = numeros;
  }
}

// No se pueden agregar productos a la orden; el motivo dice por qué
class OrdenNoModificableError extends Error {
  constructor(motivo) {
    super(motivo);
    this.motivo = motivo; // NO_ENCONTRADA | CANCELADA | PAGADA
  }
}

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// =========================================
// Obtener órdenes (con filtros opcionales)
// =========================================
// estados: lista de estados (PENDIENTE, LISTA...); estado_pago y mesa: valor único
async function getOrdenes({ estados, estado_pago, mesa } = {}) {
  const condiciones = [];
  const valores = [];

  if (estados && estados.length > 0) {
    condiciones.push(`estado IN (${estados.map(() => "?").join(",")})`);
    valores.push(...estados);
  }
  if (estado_pago) {
    condiciones.push("estado_pago = ?");
    valores.push(estado_pago);
  }
  if (mesa) {
    condiciones.push("mesa = ?");
    valores.push(mesa);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";

  const result = await conection.query(
    `
        SELECT * FROM ordenes
        ${where}
        ORDER BY fecha_creacion DESC
    `,
    valores,
  );

  return result[0];
}

// =========================================
// Obtener orden por ID
// =========================================
async function getOrdenById(id) {
  const result = await conection.query(
    `
        SELECT * FROM ordenes
        WHERE id = ?
    `,
    [id],
  );

  return result[0];
}

// =========================================
// Mesas: cada mesa con su orden abierta (si tiene)
// =========================================
// La orden abierta de una mesa es la que tiene mesa_activa = número de mesa;
// el índice único garantiza que hay una sola.
const SELECT_MESAS = `
        SELECT m.numero, m.nombre, m.activa,
               o.id AS orden_id, o.codigo, o.estado, o.estado_pago,
               o.paga_al_final, o.subtotal, o.total, o.fecha_creacion,
               (SELECT MAX(d.ronda) FROM detalle_orden d WHERE d.orden_id = o.id) AS rondas
        FROM mesas m
        LEFT JOIN ordenes o ON o.mesa_activa = m.numero
`;

// todas = true incluye las mesas desactivadas (lo usa el panel de administración)
async function getMesas({ todas = false } = {}) {
  const result = await conection.query(
    `${SELECT_MESAS} ${todas ? "" : "WHERE m.activa = 1"} ORDER BY m.numero`,
  );

  return result[0];
}

// Deja activas las mesas 1..cantidad (crea las que falten) y desactiva las demás.
// Las mesas que se van a quitar no pueden tener un pedido abierto.
async function fijarCantidadMesas(cantidad) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ocupadas] = await conexion.query(
      `SELECT mesa_activa AS numero FROM ordenes
       WHERE mesa_activa IS NOT NULL AND mesa_activa > ?
       ORDER BY mesa_activa`,
      [cantidad],
    );

    if (ocupadas.length > 0) {
      throw new MesasOcupadasError(ocupadas.map((fila) => Number(fila.numero)));
    }

    const filas = [];
    for (let numero = 1; numero <= cantidad; numero++) {
      filas.push([numero, `Mesa ${numero}`]);
    }

    await conexion.query(
      "INSERT INTO mesas (numero, nombre) VALUES ? ON DUPLICATE KEY UPDATE activa = 1",
      [filas],
    );
    await conexion.query("UPDATE mesas SET activa = 0 WHERE numero > ?", [
      cantidad,
    ]);

    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function getMesa(numero) {
  const result = await conection.query(`${SELECT_MESAS} WHERE m.numero = ?`, [
    numero,
  ]);

  return result[0][0] || null;
}

// =========================================
// Crear orden con su detalle (todo o nada)
// =========================================
// La orden y todas sus líneas se guardan en una sola transacción:
// si algo falla, no queda ninguna orden a medias.
// mesa: número de mesa (o null); pagaAlFinal: cuenta abierta que se paga al final.
async function createOrdenConDetalle(
  subtotal,
  total,
  detalles,
  { mesa = null, pagaAlFinal = false } = {},
) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    // El código definitivo se basa en el id; mientras tanto se usa uno temporal único
    let orden;
    try {
      [orden] = await conexion.query(
        `
        INSERT INTO ordenes (codigo, subtotal, total, estado, estado_pago, mesa, paga_al_final)
        VALUES (?, ?, ?, 'PENDIENTE', 'PENDIENTE', ?, ?)
      `,
        [`TMP-${randomUUID()}`, subtotal, total, mesa, pagaAlFinal ? 1 : 0],
      );
    } catch (error) {
      // El código temporal es único, así que un duplicado solo puede ser la mesa
      if (esDuplicado(error) && mesa !== null) throw new MesaOcupadaError();
      throw error;
    }

    const orden_id = orden.insertId;
    const codigo = `ORD-${String(orden_id).padStart(6, "0")}`;

    await conexion.query(`UPDATE ordenes SET codigo = ? WHERE id = ?`, [
      codigo,
      orden_id,
    ]);

    const filas = detalles.map((d) => [
      orden_id,
      d.producto_id,
      d.nombre_producto,
      d.precio_unitario,
      d.cantidad,
      d.subtotal,
      1,
    ]);

    await conexion.query(
      `
        INSERT INTO detalle_orden (
            orden_id,
            producto_id,
            nombre_producto,
            precio_unitario,
            cantidad,
            subtotal,
            ronda
        )
        VALUES ?
      `,
      [filas],
    );

    await conexion.commit();

    return { orden_id, codigo };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

// =========================================
// Agregar productos a una orden abierta (una tanda nueva)
// =========================================
// Bloquea la fila de la orden mientras trabaja: así dos cajeros que agregan al mismo
// tiempo quedan en fila, y un cobro simultáneo (que también necesita esa fila) espera
// a que termine. Solo se puede agregar si la orden no está pagada ni cancelada.
// Si estaba LISTA o ENTREGADA vuelve a PENDIENTE: cocina tiene algo nuevo que preparar.
async function agregarProductos(orden_id, detalles) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ordenes] = await conexion.query(
      "SELECT id, estado, estado_pago FROM ordenes WHERE id = ? FOR UPDATE",
      [orden_id],
    );

    if (ordenes.length === 0) throw new OrdenNoModificableError("NO_ENCONTRADA");
    if (ordenes[0].estado === "CANCELADA")
      throw new OrdenNoModificableError("CANCELADA");
    if (ordenes[0].estado_pago === "PAGADA")
      throw new OrdenNoModificableError("PAGADA");

    const [maxima] = await conexion.query(
      "SELECT COALESCE(MAX(ronda), 0) AS ronda FROM detalle_orden WHERE orden_id = ?",
      [orden_id],
    );
    const ronda = Number(maxima[0].ronda) + 1;

    const filas = detalles.map((d) => [
      orden_id,
      d.producto_id,
      d.nombre_producto,
      d.precio_unitario,
      d.cantidad,
      d.subtotal,
      ronda,
    ]);

    await conexion.query(
      `
        INSERT INTO detalle_orden (
            orden_id,
            producto_id,
            nombre_producto,
            precio_unitario,
            cantidad,
            subtotal,
            ronda
        )
        VALUES ?
      `,
      [filas],
    );

    // Los totales se recalculan siempre desde las líneas: nunca se desfasan
    await conexion.query(
      `
        UPDATE ordenes
        SET subtotal = (SELECT SUM(subtotal) FROM detalle_orden WHERE orden_id = ?),
            total = (SELECT SUM(subtotal) FROM detalle_orden WHERE orden_id = ?),
            estado = CASE WHEN estado IN ('LISTA', 'ENTREGADA') THEN 'PENDIENTE' ELSE estado END
        WHERE id = ?
      `,
      [orden_id, orden_id, orden_id],
    );

    const [actual] = await conexion.query(
      "SELECT subtotal, total, estado FROM ordenes WHERE id = ?",
      [orden_id],
    );

    await conexion.commit();

    return {
      ronda,
      subtotal: Number(actual[0].subtotal),
      total: Number(actual[0].total),
      estado: actual[0].estado,
    };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

// =========================================
// Obtener detalle de una orden
// =========================================
async function getDetalleOrden(orden_id) {
  const result = await conection.query(
    `
        SELECT * FROM detalle_orden
        WHERE orden_id = ?
        ORDER BY ronda, id
    `,
    [orden_id],
  );

  return result[0];
}

// =========================================
// Cambiar el estado de servicio de una orden
// =========================================
// El UPDATE es condicional: solo cambia si la orden sigue en el estado "desde"
// (y, si se pide, con el estado de pago esperado). Devuelve cuántas filas cambió:
// 0 significa que alguien más la modificó antes.
async function cambiarEstado(id, desde, hasta, estadoPago) {
  let sql = "UPDATE ordenes SET estado = ? WHERE id = ? AND estado = ?";
  const valores = [hasta, id, desde];

  if (estadoPago) {
    sql += " AND estado_pago = ?";
    valores.push(estadoPago);
  }

  const result = await conection.query(sql, valores);

  return result[0].affectedRows;
}

// =========================================
// Marcar una orden como pagada (solo si estaba pendiente y no está cancelada)
// =========================================
// Si se indica subtotalEsperado, solo se marca si el subtotal sigue siendo ese: así,
// si alguien agregó productos mientras se cobraba, el cobro se rechaza en vez de dejar
// productos sin cobrar.
async function marcarPagada(id, subtotalEsperado) {
  let sql = `
        UPDATE ordenes
        SET estado_pago = 'PAGADA'
        WHERE id = ? AND estado_pago = 'PENDIENTE' AND estado <> 'CANCELADA'`;
  const valores = [id];

  if (subtotalEsperado !== undefined && subtotalEsperado !== null) {
    sql += " AND subtotal = ?";
    valores.push(subtotalEsperado);
  }

  const result = await conection.query(sql, valores);

  return result[0].affectedRows;
}

// =========================================
// Revertir el pago
// =========================================
// Lo usa facturación para deshacer su cambio si no puede confirmar la factura.
// Solo si la orden no se ha entregado (o si es una cuenta abierta, que se entrega antes de pagar).
async function revertirPago(id) {
  const result = await conection.query(
    `
        UPDATE ordenes
        SET estado_pago = 'PENDIENTE'
        WHERE id = ? AND estado_pago = 'PAGADA' AND estado <> 'CANCELADA'
          AND (paga_al_final = 1 OR estado IN ('PENDIENTE', 'LISTA'))
    `,
    [id],
  );

  return result[0].affectedRows;
}

// =========================================
// Anular una orden ya pagada
// =========================================
// Lo usa facturación cuando el admin aprueba anular una venta. La orden queda CANCELADA
// (con eso se libera la mesa) pero conserva estado_pago = PAGADA: así se distingue de una
// orden cancelada antes de cobrarse (esa quedó PENDIENTE) y nadie vuelve a cobrarla.
async function anularPagada(id) {
  const result = await conection.query(
    `
        UPDATE ordenes
        SET estado = 'CANCELADA'
        WHERE id = ? AND estado_pago = 'PAGADA' AND estado <> 'CANCELADA'
    `,
    [id],
  );

  return result[0].affectedRows;
}

// =========================================
// Eliminar orden
// =========================================
async function deleteOrden(id) {
  const result = await conection.query(
    `
        DELETE FROM ordenes
        WHERE id = ?
    `,
    [id],
  );

  return result[0];
}

module.exports = {
  getOrdenes,
  getOrdenById,
  getMesas,
  getMesa,
  fijarCantidadMesas,
  createOrdenConDetalle,
  agregarProductos,
  getDetalleOrden,
  cambiarEstado,
  marcarPagada,
  revertirPago,
  anularPagada,
  deleteOrden,
  esDuplicado,
  MesaOcupadaError,
  MesasOcupadasError,
  OrdenNoModificableError,
};
