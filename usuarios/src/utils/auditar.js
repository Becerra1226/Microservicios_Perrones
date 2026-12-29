// Anota una accion en el registro de auditoria desde el propio servicio de usuarios (los demas
// servicios usan el mismo registro por HTTP). Nunca lanza un error: si no se pudo anotar, solo queda
// en el log y la accion de la persona sigue su curso.
const auditoriaModel = require("../models/auditoriaModel");

const MAX_DETALLE = 500;

function recortar(texto, max) {
  if (texto === undefined || texto === null) return null;
  const s = String(texto).trim();
  return s ? s.slice(0, max) : null;
}

// req: la peticion (de ahi salen la persona y la IP). Con `usuario` se indica quien fue cuando la
// peticion aun no trae sesion (el inicio de sesion): { id, nombre, rol }.
async function auditar(req, { accion, entidad, entidad_id, detalle, usuario }) {
  try {
    const quien = usuario || (req.usuario ? { id: req.usuario.sub, nombre: req.usuario.nombre, rol: req.usuario.rol } : {});
    await auditoriaModel.registrar({
      usuario_id: quien.id ?? null,
      usuario_nombre: recortar(quien.nombre, 150),
      rol: recortar(quien.rol, 20),
      servicio: "usuarios",
      accion,
      entidad: recortar(entidad, 40),
      entidad_id: recortar(entidad_id, 40),
      detalle: recortar(detalle, MAX_DETALLE),
      ip: recortar(req.ip, 64),
    });
  } catch (error) {
    console.error(`[AUDITORIA] No se pudo anotar ${accion}: ${error.message}`);
  }
}

module.exports = { auditar };
