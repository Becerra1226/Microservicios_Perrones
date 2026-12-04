const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Ya hay un turno abierto para ese usuario (lo garantiza un índice único)
class TurnoAbiertoError extends Error {}

const COLUMNAS = `id, usuario_id, usuario_nombre, base_efectivo, conteo_apertura,
  base_esperada, diferencia_apertura, nota_apertura,
  efectivo_deja, efectivo_retirado, comprobantes_total, comprobantes_cantidad,
  datafono_total, devoluciones_efectivo, devoluciones_tarjeta, devoluciones_transferencia,
  solicitudes_pendientes,
  abierto_en, cerrado_en, estado, cerrado_por,
  facturas, total_ventas, total_propinas,
  ventas_efectivo, ventas_tarjeta, ventas_transferencia,
  incluye_base, efectivo_esperado, efectivo_contado, diferencia,
  conteo_cierre, notas`;

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// Fecha de hoy (YYYY-MM-DD) en la zona horaria de la base de datos (Colombia)
async function getFechaHoy(diasAtras = 0) {
  const [filas] = await conection.query(
    "SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') AS fecha",
    [diasAtras],
  );
  return filas[0].fecha;
}

async function getTurnoAbierto(usuario_id) {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos WHERE usuario_id = ? AND estado = 'ABIERTO'`,
    [usuario_id],
  );
  return filas[0] || null;
}

async function getTurnoById(id) {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos WHERE id = ?`,
    [id],
  );
  return filas[0] || null;
}

// El turno que se cerró más recientemente (de cualquier cajero): lo que dejó en la caja
// es lo que debería haber al abrir el siguiente.
async function getUltimoCierre() {
  const [filas] = await conection.query(
    `SELECT id, usuario_nombre, cerrado_en, efectivo_deja
     FROM turnos WHERE estado = 'CERRADO'
     ORDER BY cerrado_en DESC, id DESC LIMIT 1`,
  );
  return filas[0] || null;
}

async function abrirTurno({
  usuario_id,
  usuario_nombre,
  base,
  conteo,
  base_esperada,
  diferencia_apertura,
  nota_apertura,
}) {
  try {
    const [resultado] = await conection.query(
      `INSERT INTO turnos
         (usuario_id, usuario_nombre, base_efectivo, conteo_apertura,
          base_esperada, diferencia_apertura, nota_apertura)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        usuario_id,
        usuario_nombre,
        base,
        conteo ? JSON.stringify(conteo) : null,
        base_esperada,
        diferencia_apertura,
        nota_apertura,
      ],
    );
    return getTurnoById(resultado.insertId);
  } catch (error) {
    if (esDuplicado(error)) throw new TurnoAbiertoError();
    throw error;
  }
}

// Últimos turnos de un usuario (el más reciente primero)
async function getTurnosDeUsuario(usuario_id, limite = 15) {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos WHERE usuario_id = ? ORDER BY id DESC LIMIT ?`,
    [usuario_id, limite],
  );
  return filas;
}

// Historial para el ADMIN. Filtra por fecha de apertura (ambas fechas incluidas).
async function listarTurnos({ desde, hasta, estado, limite = 200 }) {
  const condiciones = [
    "abierto_en >= ?",
    "abierto_en < DATE_ADD(?, INTERVAL 1 DAY)",
  ];
  const valores = [desde, hasta];

  if (estado) {
    condiciones.push("estado = ?");
    valores.push(estado);
  }

  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos
     WHERE ${condiciones.join(" AND ")}
     ORDER BY id DESC LIMIT ?`,
    [...valores, limite],
  );
  return filas;
}

// Cierra el turno y guarda la foto de las cifras. El "AND estado = 'ABIERTO'"
// evita cerrarlo dos veces si llegan dos cierres a la vez: devuelve false si ya estaba cerrado.
async function cerrarTurno(id, datos) {
  const [resultado] = await conection.query(
    `UPDATE turnos SET
        estado = 'CERRADO',
        cerrado_en = CURRENT_TIMESTAMP,
        cerrado_por = ?,
        facturas = ?, total_ventas = ?, total_propinas = ?,
        ventas_efectivo = ?, ventas_tarjeta = ?, ventas_transferencia = ?,
        incluye_base = ?, efectivo_esperado = ?, efectivo_contado = ?, diferencia = ?,
        efectivo_deja = ?, efectivo_retirado = ?,
        comprobantes_total = ?, comprobantes_cantidad = ?,
        datafono_total = ?,
        devoluciones_efectivo = ?, devoluciones_tarjeta = ?, devoluciones_transferencia = ?,
        solicitudes_pendientes = ?,
        conteo_cierre = ?, notas = ?
     WHERE id = ? AND estado = 'ABIERTO'`,
    [
      datos.cerrado_por,
      datos.facturas,
      datos.total_ventas,
      datos.total_propinas,
      datos.ventas_efectivo,
      datos.ventas_tarjeta,
      datos.ventas_transferencia,
      datos.incluye_base ? 1 : 0,
      datos.efectivo_esperado,
      datos.efectivo_contado,
      datos.diferencia,
      datos.efectivo_deja,
      datos.efectivo_retirado,
      datos.comprobantes_total,
      datos.comprobantes_cantidad,
      datos.datafono_total,
      datos.devoluciones_efectivo,
      datos.devoluciones_tarjeta,
      datos.devoluciones_transferencia,
      datos.solicitudes_pendientes,
      JSON.stringify(datos.conteo_cierre),
      datos.notas,
      id,
    ],
  );
  return resultado.affectedRows === 1;
}

// ---- Comprobantes de transferencia (el valor que el cajero va anotando en su turno) ----
async function agregarComprobante(turno_id, valor) {
  const [resultado] = await conection.query(
    "INSERT INTO comprobantes (turno_id, valor) VALUES (?, ?)",
    [turno_id, valor],
  );
  return resultado.insertId;
}

async function getComprobantes(turno_id) {
  const [filas] = await conection.query(
    "SELECT id, valor, creado_en FROM comprobantes WHERE turno_id = ? ORDER BY id",
    [turno_id],
  );
  return filas;
}

// false si ese comprobante no existe o no es de ese turno
async function borrarComprobante(turno_id, id) {
  const [resultado] = await conection.query(
    "DELETE FROM comprobantes WHERE id = ? AND turno_id = ?",
    [id, turno_id],
  );
  return resultado.affectedRows === 1;
}

module.exports = {
  getFechaHoy,
  getTurnoAbierto,
  getTurnoById,
  getUltimoCierre,
  agregarComprobante,
  getComprobantes,
  borrarComprobante,
  abrirTurno,
  getTurnosDeUsuario,
  listarTurnos,
  cerrarTurno,
  TurnoAbiertoError,
};
