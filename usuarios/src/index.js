require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const usuariosController = require("./controllers/usuariosController");
const auditoriaController = require("./controllers/auditoriaController");
const { requireAuth } = require("./middlewares/auth");
const { aplicarSeguridad, crearLimitador, rutaNoEncontrada, manejadorDeErrores } = require("./middlewares/seguridad");
const { getSecret } = require("./utils/jwt");

// Si falta JWT_SECRET, el servicio no arranca y lo dice claramente
try {
  getSecret();
} catch (error) {
  console.error(`Error de configuración: ${error.message}`);
  process.exit(1);
}

const app = express();

app.use(morgan("dev"));
// Cabeceras de seguridad, CORS por lista y limite de peticiones (middlewares/seguridad.js)
aplicarSeguridad(app);
// Ademas del bloqueo por correo, un tope de intentos de inicio de sesion por IP (contra probar muchos correos)
app.use("/usuarios/login", crearLimitador({ max: process.env.LIMITE_LOGIN || 30, ventanaSeg: 60 }));
app.use(express.json());
app.use(requireAuth({ publicas: ["POST /usuarios/login"] }));

app.use(usuariosController);
app.use(auditoriaController);

// Al final: ruta que no existe y errores (siempre en JSON y sin detalles internos)
app.use(rutaNoEncontrada);
app.use(manejadorDeErrores);

const PORT = process.env.PORT || 3003;

app.listen(PORT, () => {
  console.log(`Servidor de usuarios escuchando en el puerto ${PORT}`);
});
