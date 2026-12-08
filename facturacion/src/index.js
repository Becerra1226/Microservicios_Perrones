require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const cors = require("cors");
const facturacionController = require("./controllers/facturacionController");
const solicitudesController = require("./controllers/solicitudesController");
const cambiosController = require("./controllers/cambiosController");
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
// Cobros, facturas, solicitudes y turnos son de caja: el MESERO (que solo toma pedidos) no entra
app.use(requireRol("ADMIN", "CAJERO"));

app.use(facturacionController);
app.use(solicitudesController);
app.use(cambiosController);

const PORT = process.env.PORT || 3004;

app.listen(PORT, () => {
  console.log(`Servidor escuchando en el puerto ${PORT}`);
});
