const { Router } = require("express");
const router = Router();
const productosModel = require("../models/productosModel");
const { requireRol } = require("../middlewares/auth");
const { auditar } = require("../utils/auditoria");
const { validarProducto } = require("../utils/validacion");

// Ver el catálogo lo puede hacer cualquier usuario con sesión (el cajero lo necesita
// para tomar pedidos). Crear, editar y borrar productos es solo de ADMIN.
const soloAdmin = requireRol("ADMIN");

function idValido(valor) {
  return /^\d+$/.test(String(valor)) && Number(valor) > 0 ? Number(valor) : null;
}

// Incluye los agotados (disponible = 0): quien toma pedidos los oculta, y el
// panel de administración los muestra para poder reactivarlos.
router.get("/productos", async (req, res) => {
  try {
    res.json(await productosModel.getProductos());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al obtener los productos" });
  }
});

router.get("/productos/categoria/:categoria", async (req, res) => {
  try {
    res.json(await productosModel.getProductosByCategoria(req.params.categoria));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al obtener los productos" });
  }
});

router.get("/productos/:id", async (req, res) => {
  try {
    const id = idValido(req.params.id);

    if (!id) {
      return res.status(400).json({ error: "Id de producto inválido" });
    }

    const result = await productosModel.getProductoById(id);

    if (result.length === 0) {
      return res.status(404).json({ error: "Producto no encontrado" });
    }

    res.json(result[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al obtener el producto" });
  }
});

router.post("/productos", soloAdmin, async (req, res) => {
  try {
    const { error, datos } = validarProducto(req.body, { completo: true });

    if (error) {
      return res.status(400).json({ error });
    }

    const result = await productosModel.createProducto(datos);

    auditar(req, {
      accion: "PRODUCTO_CREADO",
      entidad: "producto",
      entidad_id: result.insertId,
      detalle: `${datos.nombre} a ${datos.precio}`,
    });

    res.status(201).json({
      mensaje: "Producto creado correctamente",
      producto: { id: result.insertId, ...datos, disponible: datos.disponible ?? 1 },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al crear producto" });
  }
});

router.patch("/productos/:id", soloAdmin, async (req, res) => {
  try {
    const id = idValido(req.params.id);

    if (!id) {
      return res.status(400).json({ error: "Id de producto inválido" });
    }

    const { error, datos } = validarProducto(req.body, { completo: false });

    if (error) {
      return res.status(400).json({ error });
    }

    // Lo de antes, para dejar anotado el precio anterior y el nuevo
    const antes = (await productosModel.getProductoById(id))?.[0];
    const result = await productosModel.updateProducto(id, datos);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Producto no encontrado" });
    }

    auditar(req, {
      accion: "PRODUCTO_EDITADO",
      entidad: "producto",
      entidad_id: id,
      detalle:
        `${antes?.nombre ?? `Producto ${id}`}: ` +
        Object.keys(datos)
          .map((campo) =>
            antes && campo in antes && String(antes[campo]) !== String(datos[campo])
              ? `${campo} ${antes[campo]} → ${datos[campo]}`
              : campo,
          )
          .join(", "),
    });

    res.json({ mensaje: "Producto actualizado" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al actualizar producto" });
  }
});

// Borrar no daña las órdenes ni las facturas viejas: guardan su propia copia del
// nombre y el precio. Para solo dejar de venderlo, marcarlo como agotado (disponible = 0).
router.delete("/productos/:id", soloAdmin, async (req, res) => {
  try {
    const id = idValido(req.params.id);

    if (!id) {
      return res.status(400).json({ error: "Id de producto inválido" });
    }

    const antes = (await productosModel.getProductoById(id))?.[0];
    const result = await productosModel.deleteProducto(id);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Producto no encontrado" });
    }

    auditar(req, { accion: "PRODUCTO_ELIMINADO", entidad: "producto", entidad_id: id, detalle: antes ? `${antes.nombre} (${antes.precio})` : null });

    res.json({ mensaje: "Producto eliminado correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al eliminar producto" });
  }
});

module.exports = router;
