require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const inventarioController = require("./controllers/inventarioController");
const internoController = require("./controllers/internoController");
const { requireAuth, requireRol } = require("./middlewares/auth");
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
// Descuentos y devoluciones que pide el servicio de pedidos (con clave interna): van antes de la
// barrera de rol porque ordenes reenvía el token de un mesero, que no entra al inventario.
app.use(internoController);
// El inventario es de caja y administración: el MESERO no entra
app.use(requireRol("ADMIN", "CAJERO"));

app.use(inventarioController);

// Al final: ruta que no existe y errores (siempre en JSON y sin detalles internos)
app.use(rutaNoEncontrada);
app.use(manejadorDeErrores);

const PORT = process.env.PORT || 3006;

app.listen(PORT, () => {
  console.log(`Servidor de inventario escuchando en el puerto ${PORT}`);
});
