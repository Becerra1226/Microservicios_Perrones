// Anota una accion importante en el registro de auditoria (que vive en el servicio de usuarios).
// El archivo es IDENTICO en los servicios productos, ordenes, facturacion, turnos e inventario.
//
// Es "lo mejor posible": se llama SIN await y nunca lanza un error ni demora la operacion. Si el servicio
// de usuarios no responde, se reintenta una vez y si sigue fallando solo queda una linea [AUDITORIA] en
// el log. La persona sale del token que se reenvia (no se puede inventar), y la IP es la de quien hizo la peticion.
//
// Necesita en el entorno: USUARIOS_URL, INTERNAL_KEY y NOMBRE_SERVICIO. Si falta alguno, no hace nada
// (asi las pruebas y los entornos sin auditoria siguen funcionando).
const MAX_DETALLE = 500;
const ESPERA_REINTENTO_MS = 800;

function recortar(valor, max) {
  if (valor === undefined || valor === null) return null;
  const s = String(valor).trim();
  return s ? s.slice(0, max) : null;
}

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

// req: la peticion de la persona. datos: { accion, entidad?, entidad_id?, detalle? }
async function auditar(req, datos) {
  try {
    const url = process.env.USUARIOS_URL;
    const clave = process.env.INTERNAL_KEY;
    const servicio = process.env.NOMBRE_SERVICIO;
    const autorizacion = req?.headers?.authorization;
    if (!url || !clave || !servicio || !autorizacion) return;

    const cuerpo = JSON.stringify({
      servicio,
      accion: datos.accion,
      entidad: recortar(datos.entidad, 40),
      entidad_id: recortar(datos.entidad_id, 40),
      detalle: recortar(datos.detalle, MAX_DETALLE),
      ip: recortar(req.ip, 64),
    });

    let ultimoError = null;
    for (let intento = 0; intento < 2; intento++) {
      try {
        const respuesta = await fetch(`${url}/auditoria`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: autorizacion,
            "X-Clave-Interna": clave,
          },
          body: cuerpo,
          signal: AbortSignal.timeout(4000),
        });
        if (respuesta.ok) return;
        ultimoError = new Error(`responde ${respuesta.status}`);
        // Un rechazo (4xx) no mejora al repetirlo
        if (respuesta.status < 500) break;
      } catch (error) {
        ultimoError = error;
      }
      if (intento === 0) await dormir(ESPERA_REINTENTO_MS);
    }
    console.error(`[AUDITORIA] No se pudo anotar ${datos.accion}: ${ultimoError?.message}`);
  } catch (error) {
    console.error(`[AUDITORIA] Error al anotar: ${error.message}`);
  }
}

module.exports = { auditar };
