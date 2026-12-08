const express = require("express");
const router = express.Router();

const turnosModel = require("../models/turnosModel");
const { requireServicio } = require("../middlewares/auth");

// Consultas entre servicios. Se montan ANTES de la barrera de rol del servicio porque quien
// pregunta (ordenes) reenvía el token de un mesero, que no puede entrar a las rutas de caja.
// Por eso exigen la clave interna: con el token solo no alcanza.

// ¿Hay algún turno de caja abierto? Ordenes lo pregunta antes de dejar que un mesero tome pedidos.
router.get("/turnos/hay-abierto", requireServicio(), async (req, res) => {
  try {
    const cantidad = await turnosModel.contarTurnosAbiertos();
    res.json({ abierto: cantidad > 0, cantidad });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al consultar los turnos abiertos" });
  }
});

module.exports = router;
