require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const cors = require("cors");
const turnosController = require("./controllers/turnosController");
const gastosController = require("./controllers/gastosController");
const internoController = require("./controllers/internoController");
const { requireAuth, requireRol } = require("./middlewares/auth");
const { getSecret } = require("./utils/jwt");

// Si falta JWT_SECRET, el servicio no arranca y lo dice claramente
try {
  getSecret();
} catch (error) {
  console.error(`Error de configuración: ${error.message}`);
  process.exit(1);
}

const app = express();

app.use(cors());
app.use(morgan("dev"));
app.use(express.json());
app.use(requireAuth());
// Consultas de otros servicios (con clave interna): van antes de la barrera de rol
app.use(internoController);
// Cobros, facturas, solicitudes y turnos son de caja: el MESERO (que solo toma pedidos) no entra
app.use(requireRol("ADMIN", "CAJERO"));

app.use(turnosController);
app.use(gastosController);

const PORT = process.env.PORT || 3005;

app.listen(PORT, () => {
  console.log(`Servidor de turnos escuchando en el puerto ${PORT}`);
});
