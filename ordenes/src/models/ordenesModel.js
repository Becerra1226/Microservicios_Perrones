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

// =========================================
// Obtener órdenes (con filtros opcionales)
// =========================================
async function getOrdenes({ estado, estado_pago } = {}) {
  const condiciones = [];
  const valores = [];

  if (estado) {
    condiciones.push("estado = ?");
    valores.push(estado);
  }
  if (estado_pago) {
    condiciones.push("estado_pago = ?");
    valores.push(estado_pago);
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
// Crear orden con su detalle (todo o nada)
// =========================================
// La orden y todas sus líneas se guardan en una sola transacción:
// si algo falla, no queda ninguna orden a medias.
async function createOrdenConDetalle(subtotal, total, detalles) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    // El código definitivo se basa en el id; mientras tanto se usa uno temporal único
    const [orden] = await conexion.query(
      `
        INSERT INTO ordenes (codigo, subtotal, total, estado, estado_pago)
        VALUES (?, ?, ?, 'PENDIENTE', 'PENDIENTE')
      `,
      [`TMP-${randomUUID()}`, subtotal, total],
    );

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
    ]);

    await conexion.query(
      `
        INSERT INTO detalle_orden (
            orden_id,
            producto_id,
            nombre_producto,
            precio_unitario,
            cantidad,
            subtotal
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
// Obtener detalle de una orden
// =========================================
async function getDetalleOrden(orden_id) {
  const result = await conection.query(
    `
        SELECT * FROM detalle_orden
        WHERE orden_id = ?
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
async function marcarPagada(id) {
  const result = await conection.query(
    `
        UPDATE ordenes
        SET estado_pago = 'PAGADA'
        WHERE id = ? AND estado_pago = 'PENDIENTE' AND estado <> 'CANCELADA'
    `,
    [id],
  );

  return result[0].affectedRows;
}

// =========================================
// Revertir el pago (solo si la orden sigue pendiente de servicio)
// =========================================
// Lo usa facturación para deshacer su cambio si no puede confirmar la factura.
async function revertirPago(id) {
  const result = await conection.query(
    `
        UPDATE ordenes
        SET estado_pago = 'PENDIENTE'
        WHERE id = ? AND estado_pago = 'PAGADA' AND estado = 'PENDIENTE'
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
  createOrdenConDetalle,
  getDetalleOrden,
  cambiarEstado,
  marcarPagada,
  revertirPago,
  deleteOrden,
};
