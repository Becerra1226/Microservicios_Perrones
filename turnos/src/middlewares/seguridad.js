// Seguridad comun a los servicios (el archivo es IDENTICO en todos): CORS por lista, cabeceras
// de seguridad (helmet), limite de peticiones por IP y errores en JSON sin detalles internos.
//
// Variables de entorno (todas opcionales):
//   CORS_ORIGENES       origenes del navegador permitidos, separados por coma. Por defecto solo el
//                       frontend de desarrollo (http://localhost:5173 y http://127.0.0.1:5173).
//                       "*" las deja abiertas a cualquier origen (no recomendado).
//   LIMITE_PETICIONES   maximo de peticiones por IP en cada ventana (por defecto 1000; 0 = sin limite)
//   LIMITE_VENTANA_SEG  duracion de la ventana en segundos (por defecto 60)
//   TRUST_PROXY         cuando haya un proxy delante (produccion): cuantos saltos confiar ("1"),
//                       "loopback", etc. Sin esto, la IP es la de quien se conecta directo.
const crypto = require("crypto");
const cors = require("cors");
const helmet = require("helmet");

const ORIGENES_POR_DEFECTO = ["http://localhost:5173", "http://127.0.0.1:5173"];

// Lista de origenes permitidos, o "*" si se dejo abierto
function origenesPermitidos(valor = process.env.CORS_ORIGENES) {
  const texto = String(valor ?? "").trim();
  if (!texto) return ORIGENES_POR_DEFECTO;
  if (texto === "*") return "*";
  return texto
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function crearCors(valor) {
  const permitidos = origenesPermitidos(valor);
  return cors({
    origin(origen, devolver) {
      // Sin cabecera Origin no es un navegador de otra pagina (otro servicio, curl, scripts): se deja pasar
      if (!origen || permitidos === "*" || permitidos.includes(origen)) return devolver(null, true);
      // Origen no permitido: no se agregan cabeceras CORS y el navegador bloquea la respuesta
      return devolver(null, false);
    },
  });
}

function mismaClave(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Limite de peticiones por IP en una ventana fija, en memoria. Las llamadas entre servicios (con la
// clave interna correcta) no cuentan: son del propio sistema.
function crearLimitador({ max, ventanaSeg, claveInterna = () => process.env.INTERNAL_KEY } = {}) {
  const maximo = Number(max ?? process.env.LIMITE_PETICIONES ?? 1000);
  const ventana = Number(ventanaSeg ?? process.env.LIMITE_VENTANA_SEG ?? 60) * 1000;
  if (!Number.isFinite(maximo) || maximo <= 0) return (req, res, next) => next();

  const contadores = new Map(); // ip -> { n, hasta }
  const limpieza = setInterval(() => {
    const ahora = Date.now();
    for (const [ip, c] of contadores) if (c.hasta <= ahora) contadores.delete(ip);
  }, Math.max(ventana, 1000));
  limpieza.unref();

  return (req, res, next) => {
    if (req.method === "OPTIONS") return next(); // la consulta previa de CORS no cuenta
    const interna = claveInterna();
    if (interna && mismaClave(req.headers["x-clave-interna"], interna)) return next();

    const ahora = Date.now();
    const ip = req.ip || "desconocida";
    let c = contadores.get(ip);
    if (!c || c.hasta <= ahora) {
      c = { n: 0, hasta: ahora + ventana };
      contadores.set(ip, c);
    }
    c.n += 1;
    if (c.n > maximo) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((c.hasta - ahora) / 1000))));
      return res.status(429).json({
        error: "Demasiadas peticiones seguidas. Espera unos segundos e intenta de nuevo.",
        codigo: "DEMASIADAS_PETICIONES",
      });
    }
    return next();
  };
}

function valorTrustProxy(valor) {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;
  if (/^\d+$/.test(texto)) return Number(texto);
  if (texto === "true") return true;
  if (texto === "false") return false;
  return texto;
}

// Va ANTES de las rutas: cabeceras de seguridad, CORS y limite de peticiones
function aplicarSeguridad(app) {
  const proxy = valorTrustProxy(process.env.TRUST_PROXY);
  if (proxy !== null) app.set("trust proxy", proxy);
  // La API solo responde JSON, que otras paginas pueden leer si CORS las permite
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(crearCors());
  app.use(crearLimitador());
}

// 404 en JSON (por defecto Express responde una pagina HTML)
function rutaNoEncontrada(req, res) {
  res.status(404).json({ error: "Ruta no encontrada" });
}

// Va DESPUES de las rutas. Nunca muestra el detalle interno de un error ni su traza
function manejadorDeErrores(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "El cuerpo de la petición no es un JSON válido" });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "La petición es demasiado grande" });
  }
  const estado = err?.status || err?.statusCode;
  if (estado >= 400 && estado < 500) {
    return res.status(estado).json({ error: "Petición no válida" });
  }
  console.error(err);
  return res.status(500).json({ error: "Error interno del servidor" });
}

module.exports = {
  aplicarSeguridad,
  crearCors,
  crearLimitador,
  origenesPermitidos,
  rutaNoEncontrada,
  manejadorDeErrores,
};
