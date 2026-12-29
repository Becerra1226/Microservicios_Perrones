const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// =========================================
// Agregar una fila al registro. Solo hay "agregar" y "consultar": nada se edita ni se borra.
// datos: { usuario_id, usuario_nombre, rol, servicio, accion, entidad, entidad_id, detalle, ip }
// =========================================

async function registrar(datos) {
  const [resultado] = await conection.query(
    `INSERT INTO auditoria (usuario_id, usuario_nombre, rol, servicio, accion, entidad, entidad_id, detalle, ip)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.usuario_id ?? null,
      datos.usuario_nombre ?? null,
      datos.rol ?? null,
      datos.servicio,
      datos.accion,
      datos.entidad ?? null,
      datos.entidad_id ?? null,
      datos.detalle ?? null,
      datos.ip ?? null,
    ],
  );
  return resultado.insertId;
}

// =========================================
// Consultar con filtros, de lo mas nuevo a lo mas viejo, en paginas.
// filtros: { desde, hasta (AAAA-MM-DD, ambos dias incluidos), usuario_id, accion, servicio, q, limite, offset }
// =========================================

async function listar(filtros) {
  const condiciones = [];
  const valores = [];

  if (filtros.desde) {
    condiciones.push("fecha >= ?");
    valores.push(filtros.desde);
  }
  if (filtros.hasta) {
    condiciones.push("fecha < DATE_ADD(?, INTERVAL 1 DAY)");
    valores.push(filtros.hasta);
  }
  if (filtros.usuario_id) {
    condiciones.push("usuario_id = ?");
    valores.push(filtros.usuario_id);
  }
  if (filtros.accion) {
    condiciones.push("accion = ?");
    valores.push(filtros.accion);
  }
  if (filtros.servicio) {
    condiciones.push("servicio = ?");
    valores.push(filtros.servicio);
  }
  if (filtros.q) {
    // Se buscan tal cual los % y _ que escriba la persona
    const patron = `%${filtros.q.replace(/[\\%_]/g, "\\$&")}%`;
    condiciones.push("(detalle LIKE ? OR entidad_id LIKE ? OR usuario_nombre LIKE ?)");
    valores.push(patron, patron, patron);
  }

  const donde = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";

  const [[{ total }]] = await conection.query(
    `SELECT COUNT(*) AS total FROM auditoria ${donde}`,
    valores,
  );
  const [lista] = await conection.query(
    `SELECT id, fecha, usuario_id, usuario_nombre, rol, servicio, accion, entidad, entidad_id, detalle, ip
        FROM auditoria ${donde}
        ORDER BY id DESC
        LIMIT ? OFFSET ?`,
    [...valores, filtros.limite, filtros.offset],
  );
  return { total: Number(total), lista };
}

module.exports = { registrar, listar };
