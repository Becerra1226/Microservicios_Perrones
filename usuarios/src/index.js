require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const cors = require("cors");
const usuariosController = require("./controllers/usuariosController");
const { requireAuth } = require("./middlewares/auth");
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
app.use(requireAuth({ publicas: ["POST /usuarios/login"] }));

app.use(usuariosController);

const PORT = process.env.PORT || 3003;

app.listen(PORT, () => {
  console.log(`Servidor de usuarios escuchando en el puerto ${PORT}`);
});
