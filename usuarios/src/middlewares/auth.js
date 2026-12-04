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

module.exports = { requireAuth };
