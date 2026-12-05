const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Intentos fallidos de inicio de sesión, por correo (esté o no registrado: así no se puede
// averiguar qué correos existen). Todo se calcula con el reloj de MySQL (NOW()).

// =========================================
// ¿Está bloqueado este correo ahora? Devuelve { bloqueado, restante_segundos }
// =========================================

async function estadoBloqueo(correo) {
  const [filas] = await conection.query(
    `SELECT TIMESTAMPDIFF(SECOND, NOW(), bloqueado_hasta) AS restante_segundos
        FROM intentos_login
        WHERE correo = ? AND bloqueado_hasta > NOW()`,
    [correo],
  );
  if (filas.length === 0) return { bloqueado: false, restante_segundos: 0 };
  return { bloqueado: true, restante_segundos: Math.max(1, Number(filas[0].restante_segundos)) };
}

// =========================================
// Anota un intento fallido. Si llegan `max` seguidos, bloquea el correo `minutos` minutos.
// Los fallos viejos (sin intentos en `minutos` minutos) no cuentan: se empieza de nuevo.
// Devuelve { fallidos, bloqueado, nuevoBloqueo, restante_segundos }. `nuevoBloqueo` es true
// para UNA sola petición (la que bloqueó), aunque lleguen muchas a la vez: sirve para avisar
// una sola vez.
// =========================================

async function registrarFallo(correo, ip, { max, minutos }) {
  await conection.query(
    `INSERT INTO intentos_login (correo, fallidos, ultimo_intento, ultima_ip)
        VALUES (?, 1, NOW(), ?)
        ON DUPLICATE KEY UPDATE
          fallidos = IF(ultimo_intento <= DATE_SUB(NOW(), INTERVAL ? MINUTE)
                        AND (bloqueado_hasta IS NULL OR bloqueado_hasta <= NOW()), 1, fallidos + 1),
          ultimo_intento = NOW(),
          ultima_ip = ?`,
    [correo, ip || null, minutos, ip || null],
  );

  const [filas] = await conection.query(
    "SELECT fallidos FROM intentos_login WHERE correo = ?",
    [correo],
  );
  const fallidos = Number(filas[0]?.fallidos || 0);

  let nuevoBloqueo = false;
  if (fallidos >= max) {
    // Solo la primera petición que llega aquí cambia la fila (las demás ven 0 filas)
    const [resultado] = await conection.query(
      `UPDATE intentos_login
          SET bloqueado_hasta = DATE_ADD(NOW(), INTERVAL ? MINUTE), bloqueos = bloqueos + 1
          WHERE correo = ? AND (bloqueado_hasta IS NULL OR bloqueado_hasta <= NOW())`,
      [minutos, correo],
    );
    nuevoBloqueo = resultado.affectedRows === 1;
  }

  const estado = await estadoBloqueo(correo);
  return { fallidos, bloqueado: estado.bloqueado, nuevoBloqueo, restante_segundos: estado.restante_segundos };
}

// =========================================
// Inicio de sesión correcto o desbloqueo del administrador: se olvidan los fallos
// =========================================

async function limpiar(correo) {
  const [resultado] = await conection.query(
    "DELETE FROM intentos_login WHERE correo = ?",
    [correo],
  );
  return resultado.affectedRows;
}

// Borra los registros de más de un día que ya no están bloqueados
async function limpiarViejos() {
  await conection.query(
    `DELETE FROM intentos_login
        WHERE ultimo_intento < DATE_SUB(NOW(), INTERVAL 1 DAY)
          AND (bloqueado_hasta IS NULL OR bloqueado_hasta < NOW())`,
  );
}

module.exports = { estadoBloqueo, registrarFallo, limpiar, limpiarViejos };
