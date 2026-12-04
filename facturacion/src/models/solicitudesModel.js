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
class ErrorDeSolicitud extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// Esa factura ya tiene una solicitud pendiente (lo garantiza un índice único)
class SolicitudPendienteError extends Error {}

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// Una solicitud con los datos de su factura. Se usa en las consultas de lectura.
const SELECT_SOLICITUD = `
  SELECT s.*, f.codigo AS factura_codigo, f.orden_id, f.total AS factura_total,
         f.turno_id AS factura_turno_id, f.estado AS factura_estado
  FROM solicitudes s
  JOIN facturas f ON f.id = s.factura_id`;

const leerJson = (valor) => {
  if (valor === null || valor === undefined) return null;
  return typeof valor === "string" ? JSON.parse(valor) : valor;
};

async function crear({
  factura_id,
  tipo,
  motivo,
  detalle,
  valor_maximo,
  turno_id,
  usuario_id,
  usuario_nombre,
}) {
  try {
    const [resultado] = await conection.query(
      `INSERT INTO solicitudes
         (factura_id, tipo, motivo, detalle, valor_maximo, turno_id,
          solicitado_por_id, solicitado_por_nombre)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        factura_id,
        tipo,
        motivo,
        detalle ? JSON.stringify(detalle) : null,
        valor_maximo,
        turno_id,
        usuario_id,
        usuario_nombre,
      ],
    );
    return resultado.insertId;
  } catch (error) {
    if (esDuplicado(error)) throw new SolicitudPendienteError();
    throw error;
  }
}

async function getById(id) {
  const [filas] = await conection.query(`${SELECT_SOLICITUD} WHERE s.id = ?`, [id]);
  return filas[0] || null;
}

// Filtros opcionales (se combinan con AND): usuarioId, estado, turnoId, facturaId y
// porDevolver (aprobadas con dinero que el cajero aún no confirma haber devuelto).
async function listar({ usuarioId, estado, turnoId, facturaId, porDevolver, limite = 200 }) {
  const condiciones = [];
  const valores = [];

  if (usuarioId !== undefined) {
    condiciones.push("s.solicitado_por_id = ?");
    valores.push(usuarioId);
  }
  if (estado !== undefined) {
    condiciones.push("s.estado = ?");
    valores.push(estado);
  }
  if (turnoId !== undefined) {
    condiciones.push("s.turno_id = ?");
    valores.push(turnoId);
  }
  if (facturaId !== undefined) {
    condiciones.push("s.factura_id = ?");
    valores.push(facturaId);
  }
  if (porDevolver) {
    condiciones.push("s.estado = 'APROBADA' AND s.valor_devolver > 0 AND s.devuelto = 0");
  }

  const where = condiciones.length > 0 ? `WHERE ${condiciones.join(" AND ")}` : "";
  const [filas] = await conection.query(
    `${SELECT_SOLICITUD} ${where} ORDER BY s.id DESC LIMIT ?`,
    [...valores, limite],
  );
  return filas;
}

// Lo ya aprobado como devolución parcial de una factura (para no devolver dos veces lo mismo)
async function getParcialesAprobadas(factura_id) {
  const [filas] = await conection.query(
    `SELECT detalle, valor_devolver FROM solicitudes
     WHERE factura_id = ? AND tipo = 'DEVOLUCION_PARCIAL' AND estado = 'APROBADA'`,
    [factura_id],
  );
  return filas.map((f) => ({ detalle: leerJson(f.detalle), valor: Number(f.valor_devolver) }));
}

// Aprueba una solicitud (todo o nada). Dentro de UNA transacción:
//   - ANULACION: marca la factura ANULADA.
//   - CAMBIO_METODO: si aplicarPagos, cambia los pagos de la factura por los nuevos
//     (los anteriores quedan guardados en el detalle); si no, queda solo como nota aprobada.
//   - DEVOLUCION_PARCIAL: no toca la factura (el dinero devuelto se cuenta al confirmarlo).
// antesDeConfirmar({ solicitud, factura }) se ejecuta justo antes del commit: es el momento
// de anular la orden en el MS Órdenes. Si lanza un error, no se cambia nada.
async function aprobar(id, { valor_devolver, nota, admin, aplicarPagos }, { antesDeConfirmar }) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [filas] = await conexion.query(
      "SELECT * FROM solicitudes WHERE id = ? FOR UPDATE",
      [id],
    );
    const solicitud = filas[0];
    if (!solicitud) throw new ErrorDeSolicitud(404, "Solicitud no encontrada");
    if (solicitud.estado !== "PENDIENTE") {
      throw new ErrorDeSolicitud(409, "Esta solicitud ya fue resuelta");
    }

    const [facturas] = await conexion.query(
      "SELECT * FROM facturas WHERE id = ? FOR UPDATE",
      [solicitud.factura_id],
    );
    const factura = facturas[0];
    if (!factura) throw new ErrorDeSolicitud(404, "Factura no encontrada");
    if (factura.estado !== "EMITIDA") {
      throw new ErrorDeSolicitud(409, "La factura ya está anulada");
    }

    const maximo = Number(solicitud.valor_maximo);
    const valor = valor_devolver === undefined ? maximo : valor_devolver;
    if (solicitud.tipo === "CAMBIO_METODO" ? valor !== 0 : !(valor >= 0 && valor <= maximo)) {
      throw new ErrorDeSolicitud(
        400,
        solicitud.tipo === "CAMBIO_METODO"
          ? "Un cambio de método de pago no devuelve dinero"
          : `El valor a devolver debe estar entre 0 y ${maximo}`,
      );
    }

    let detalle = leerJson(solicitud.detalle);
    let aplicada = 0;

    if (solicitud.tipo === "ANULACION") {
      const [r] = await conexion.query(
        `UPDATE facturas SET estado = 'ANULADA', anulada_en = CURRENT_TIMESTAMP
         WHERE id = ? AND estado = 'EMITIDA'`,
        [factura.id],
      );
      if (r.affectedRows !== 1) throw new ErrorDeSolicitud(409, "La factura ya está anulada");
    } else if (solicitud.tipo === "CAMBIO_METODO" && aplicarPagos) {
      const [anteriores] = await conexion.query(
        "SELECT metodo_pago, valor FROM pagos WHERE factura_id = ? ORDER BY id FOR UPDATE",
        [factura.id],
      );
      await conexion.query("DELETE FROM pagos WHERE factura_id = ?", [factura.id]);
      await conexion.query("INSERT INTO pagos (factura_id, metodo_pago, valor) VALUES ?", [
        detalle.pagos_nuevos.map((p) => [factura.id, p.metodo_pago, p.valor]),
      ]);
      detalle = {
        ...detalle,
        pagos_anteriores: anteriores.map((p) => ({
          metodo_pago: p.metodo_pago,
          valor: Number(p.valor),
        })),
      };
      aplicada = 1;
    }

    await conexion.query(
      `UPDATE solicitudes SET estado = 'APROBADA', valor_devolver = ?, aplicada = ?, detalle = ?,
          resuelta_por_nombre = ?, resuelta_en = CURRENT_TIMESTAMP, nota_admin = ?
       WHERE id = ? AND estado = 'PENDIENTE'`,
      [valor, aplicada, detalle ? JSON.stringify(detalle) : null, admin, nota, id],
    );

    if (antesDeConfirmar) await antesDeConfirmar({ solicitud, factura });

    await conexion.commit();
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

// false si la solicitud ya no estaba pendiente
async function rechazar(id, { nota, admin }) {
  const [r] = await conection.query(
    `UPDATE solicitudes SET estado = 'RECHAZADA', resuelta_por_nombre = ?,
        resuelta_en = CURRENT_TIMESTAMP, nota_admin = ?
     WHERE id = ? AND estado = 'PENDIENTE'`,
    [admin, nota, id],
  );
  return r.affectedRows === 1;
}

// El cajero confirma que ya entregó el dinero. false si no se podía (no aprobada, sin dinero
// que devolver o ya registrada), así dos confirmaciones a la vez no descuentan dos veces.
async function registrarDevolucion(id, { metodo, usuario_id, usuario_nombre, turno_id }) {
  const [r] = await conection.query(
    `UPDATE solicitudes SET devuelto = 1, metodo_devolucion = ?, devuelto_en = CURRENT_TIMESTAMP,
        devuelto_por_id = ?, devuelto_por_nombre = ?, devuelto_turno_id = ?
     WHERE id = ? AND estado = 'APROBADA' AND valor_devolver > 0 AND devuelto = 0`,
    [metodo, usuario_id, usuario_nombre, turno_id, id],
  );
  return r.affectedRows === 1;
}

module.exports = {
  crear,
  getById,
  listar,
  getParcialesAprobadas,
  aprobar,
  rechazar,
  registrarDevolucion,
  ErrorDeSolicitud,
  SolicitudPendienteError,
};
