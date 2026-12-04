const mysql = require("mysql2/promise");

require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

async function getKey(idempotency_key) {
  const result = await conection.query(
    `SELECT *
         FROM idempotency_keys
         WHERE idempotency_key = ?`,
    [idempotency_key],
  );

  return result[0];
}

// =========================================
// Reservar la clave dentro de una transacción
// =========================================
// Si otra petición ya la tiene (o la está guardando), MySQL lanza ER_DUP_ENTRY:
// así dos peticiones con la misma clave nunca crean dos facturas.
async function reservarKey(conexion, idempotency_key, endpoint) {
  await conexion.query(
    `INSERT INTO idempotency_keys
        (idempotency_key, endpoint, response)
        VALUES (?, ?, ?)`,
    [idempotency_key, endpoint, "{}"],
  );
}

// =========================================
// Guardar la respuesta definitiva (misma transacción que la factura)
// =========================================
async function guardarRespuesta(conexion, idempotency_key, response) {
  await conexion.query(
    `UPDATE idempotency_keys
         SET response = ?
         WHERE idempotency_key = ?`,
    [JSON.stringify(response), idempotency_key],
  );
}

module.exports = {
  getKey,
  reservarKey,
  guardarRespuesta,
};
