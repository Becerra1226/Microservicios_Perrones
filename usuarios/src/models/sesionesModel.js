const crypto = require("crypto");
const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Las fechas se calculan en MySQL (NOW()), no en Node: así no dependen de la zona horaria
// de cada contenedor y todo se compara con el mismo reloj.

// =========================================
// Crear una sesión (un inicio de sesión). Devuelve su id, que viaja dentro del token.
// =========================================

async function crearSesion({ usuario_id, ip, duracionSegundos }) {
  const id = crypto.randomUUID();
  await conection.query(
    `INSERT INTO sesiones (id, usuario_id, expira_en, ip)
        VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND), ?)`,
    [id, usuario_id, duracionSegundos, ip || null],
  );
  return id;
}

// =========================================
// La sesión si sigue activa (no cerrada, no vencida y con su usuario vivo), con los datos
// ACTUALES del usuario. Si no, null.
// =========================================

async function getSesionActiva(id) {
  const [filas] = await conection.query(
    `SELECT s.id, s.usuario_id,
            TIMESTAMPDIFF(SECOND, NOW(), s.expira_en) AS restante_segundos,
            u.nombre, u.correo, u.rol
        FROM sesiones s
        JOIN usuarios u ON u.id = s.usuario_id
        WHERE s.id = ? AND s.revocada_en IS NULL AND s.expira_en > NOW()`,
    [id],
  );
  return filas[0] || null;
}

async function marcarRenovacion(id) {
  await conection.query(
    "UPDATE sesiones SET ultima_renovacion = NOW() WHERE id = ?",
    [id],
  );
}

// =========================================
// Cerrar sesión: esa sesión ya no se puede renovar
// =========================================

async function revocarSesion(id) {
  const [resultado] = await conection.query(
    "UPDATE sesiones SET revocada_en = NOW() WHERE id = ? AND revocada_en IS NULL",
    [id],
  );
  return resultado.affectedRows;
}

// Cierra todas las sesiones de un usuario (por ejemplo, al cambiarle la contraseña).
// exceptoId: una sesión que se conserva (la de quien hace el cambio).
async function revocarSesionesDeUsuario(usuario_id, exceptoId = null) {
  const [resultado] = exceptoId
    ? await conection.query(
        `UPDATE sesiones SET revocada_en = NOW()
            WHERE usuario_id = ? AND revocada_en IS NULL AND id <> ?`,
        [usuario_id, exceptoId],
      )
    : await conection.query(
        `UPDATE sesiones SET revocada_en = NOW()
            WHERE usuario_id = ? AND revocada_en IS NULL`,
        [usuario_id],
      );
  return resultado.affectedRows;
}

// Borra las sesiones que ya no sirven hace más de una semana
async function limpiarSesionesViejas() {
  await conection.query(
    `DELETE FROM sesiones
        WHERE expira_en < DATE_SUB(NOW(), INTERVAL 7 DAY)
           OR revocada_en < DATE_SUB(NOW(), INTERVAL 7 DAY)`,
  );
}

module.exports = {
  crearSesion,
  getSesionActiva,
  marcarRenovacion,
  revocarSesion,
  revocarSesionesDeUsuario,
  limpiarSesionesViejas,
};
