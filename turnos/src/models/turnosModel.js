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

async function abrirTurno({ usuario_id, usuario_nombre, base, conteo }) {
  try {
    const [resultado] = await conection.query(
      `INSERT INTO turnos (usuario_id, usuario_nombre, base_efectivo, conteo_apertura)
       VALUES (?, ?, ?, ?)`,
      [usuario_id, usuario_nombre, base, conteo ? JSON.stringify(conteo) : null],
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
      JSON.stringify(datos.conteo_cierre),
      datos.notas,
      id,
    ],
  );
  return resultado.affectedRows === 1;
}

module.exports = {
  getFechaHoy,
  getTurnoAbierto,
  getTurnoById,
  abrirTurno,
  getTurnosDeUsuario,
  listarTurnos,
  cerrarTurno,
  TurnoAbiertoError,
};
