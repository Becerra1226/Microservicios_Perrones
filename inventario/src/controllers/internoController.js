const express = require("express");
const router = express.Router();

const modelo = require("../models/inventarioModel");
const v = require("./validar");
const { requireServicio } = require("../middlewares/auth");

const { InventarioError } = modelo;

// Lo que pide el servicio de pedidos. Exige la clave interna: el navegador no puede llamarlo.
// POST /inventario/consumos            { referencia, tipo: "VENTA" | "DEVOLUCION", lineas: [{ producto_id, cantidad }] }
// La referencia identifica la tanda (o la cancelación): si se repite, no se descuenta dos veces.
router.post("/inventario/consumos", requireServicio(), async (req, res) => {
  try {
    const b = req.body || {};
    if (typeof b.referencia !== "string" || !/^[A-Za-z0-9:_-]{3,60}$/.test(b.referencia)) {
      throw new InventarioError(400, "La referencia no es válida");
    }
    if (!["VENTA", "DEVOLUCION"].includes(b.tipo)) {
      throw new InventarioError(400, "El tipo debe ser VENTA o DEVOLUCION");
    }
    if (!Array.isArray(b.lineas) || b.lineas.length === 0 || b.lineas.length > 200) {
      throw new InventarioError(400, "Indica entre 1 y 200 productos");
    }

    // Las unidades vendidas son enteros (la receta es la que lleva decimales)
    const lineas = b.lineas.map((l) => {
      const producto_id = v.id((l || {}).producto_id, "El producto");
      const unidades = Number((l || {}).cantidad);
      if (!Number.isInteger(unidades) || unidades < 1 || unidades > 100000) {
        throw new InventarioError(400, "La cantidad de cada producto debe ser un entero mayor que cero");
      }
      return { producto_id, cantidad: unidades };
    });

    const usuario = {
      id: Number(req.usuario.sub) || null,
      nombre: String(req.usuario.nombre || req.usuario.correo || "Usuario").slice(0, 100),
    };

    res.json(await modelo.aplicarConsumo({ referencia: b.referencia, tipo: b.tipo, lineas, usuario }));
  } catch (error) {
    if (error instanceof InventarioError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: "Error al descontar el inventario" });
  }
});

module.exports = router;
