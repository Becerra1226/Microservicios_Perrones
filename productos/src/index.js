require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const productoscontroller = require("./controllers/productosController");
const { requireAuth } = require("./middlewares/auth");
const { aplicarSeguridad, rutaNoEncontrada, manejadorDeErrores } = require("./middlewares/seguridad");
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
app.use(express.json());
app.use(requireAuth());

app.use(productoscontroller);

// Al final: ruta que no existe y errores (siempre en JSON y sin detalles internos)
app.use(rutaNoEncontrada);
app.use(manejadorDeErrores);

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`Servidor escuchando en el puerto ${PORT}`);
});
