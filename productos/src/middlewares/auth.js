const crypto = require("crypto");
const { verificar } = require("../utils/jwt");

// publicas: rutas que no necesitan token, con el formato "METODO /ruta"
// Ejemplo: requireAuth({ publicas: ["POST /usuarios/login"] })
function requireAuth({ publicas = [] } = {}) {
  return (req, res, next) => {
    if (publicas.includes(`${req.method} ${req.path}`)) {
      return next();
    }

    const [esquema, token] = (req.headers.authorization || "").split(" ");
    if (esquema !== "Bearer" || !token) {
      return res.status(401).json({ error: "Token requerido" });
    }

    try {
      req.usuario = verificar(token);
      return next();
    } catch (error) {
      if (error.code === "TOKEN_EXPIRADO") {
        return res
          .status(401)
          .json({ error: "La sesión expiró, inicia sesión de nuevo" });
      }
      if (error.code === "TOKEN_INVALIDO") {
        return res.status(401).json({ error: "Token inválido" });
      }
      console.error(error);
      return res
        .status(500)
        .json({ error: "Error de configuración de autenticación" });
    }
  };
}

// Deja pasar solo a usuarios con alguno de los roles indicados.
// Va DESPUES de requireAuth (que es quien lee el token y llena req.usuario).
// Ejemplo: router.delete("/productos/:id", requireRol("ADMIN"), handler)
function requireRol(...roles) {
  return (req, res, next) => {
    if (!req.usuario || !roles.includes(req.usuario.rol)) {
      return res
        .status(403)
        .json({ error: "No tienes permiso para realizar esta acción" });
    }
    return next();
  };
}

// Compara dos textos sin dar pistas por el tiempo que tarda la comparación.
function iguales(a, b) {
  const hash = (texto) => crypto.createHash("sha256").update(texto).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

// Para rutas que solo debe llamar OTRO SERVICIO (por ejemplo, facturación marcando una orden
// como pagada), nunca el navegador. El servicio que llama manda la clave compartida
// INTERNAL_KEY en el encabezado X-Clave-Interna; el navegador no la conoce. Va DESPUÉS de
// requireAuth: la persona sigue identificada por su token (queda en los registros), pero con
// el token solo no alcanza. Si el servidor no tiene la clave configurada, rechaza todo.
// Ejemplo: router.patch("/ordenes/:id/pago", requireServicio(), handler)
function requireServicio() {
  return (req, res, next) => {
    const esperada = process.env.INTERNAL_KEY;
    if (!esperada) {
      console.error("Falta INTERNAL_KEY: se rechazan las rutas internas");
      return res
        .status(500)
        .json({ error: "Error de configuración: falta la clave interna del sistema" });
    }

    const recibida = req.headers["x-clave-interna"];
    if (typeof recibida !== "string" || !iguales(recibida, esperada)) {
      return res
        .status(403)
        .json({ error: "Esta acción solo la puede hacer el sistema, no se puede pedir directamente" });
    }
    return next();
  };
}

module.exports = { requireAuth, requireRol, requireServicio };
