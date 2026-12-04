const express = require("express");
const router = express.Router();
const axios = require("axios");
const ordenesModel = require("../models/ordenesModel");

// Estado de servicio de la orden y estado de cobro son independientes
const ESTADOS = ["PENDIENTE", "ENTREGADA", "CANCELADA"];
const ESTADOS_PAGO = ["PENDIENTE", "PAGADA"];

// Transiciones permitidas del estado de servicio (ENTREGADA y CANCELADA son finales)
const TRANSICIONES = {
  PENDIENTE: ["ENTREGADA", "CANCELADA"],
  ENTREGADA: [],
  CANCELADA: [],
};

// Autoservicio: el pedido no se entrega hasta que se paga.
// Cuando existan las mesas (se sirve y luego se paga) esta regla se desactiva para ellas.
const REQUIERE_PAGO_PARA_ENTREGAR = true;

const MAX_CANTIDAD = 100;
const MAX_LINEAS = 100;

// Error con un código HTTP asociado, para responder de forma clara
class ErrorDeServicio extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// Acepta enteros positivos como número o como texto ("25"); lo demás devuelve NaN
function aEntero(valor) {
  if (typeof valor === "number") return Number.isInteger(valor) ? valor : NaN;
  if (typeof valor === "string" && /^\d+$/.test(valor.trim())) {
    return Number(valor.trim());
  }
  return NaN;
}

// Los valores de dinero se calculan en centavos enteros para evitar errores de decimales
const aCentavos = (valor) => Math.round(Number(valor) * 100);

// Consulta un producto al MS Productos reenviando el token de quien hace la petición
async function obtenerProducto(id, authorization) {
  let respuesta;

  try {
    respuesta = await axios.get(
      `${process.env.PRODUCTOS_URL}/productos/${id}`,
      { headers: { Authorization: authorization }, timeout: 5000 },
    );
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(
        401,
        "La sesión expiró, inicia sesión de nuevo",
      );
    }
    if (error.response?.status === 404) {
      throw new ErrorDeServicio(404, `Producto ${id} no encontrado`);
    }
    if (!error.response) {
      throw new ErrorDeServicio(
        503,
        "El servicio de productos no está disponible",
      );
    }
    throw new ErrorDeServicio(
      502,
      "Error al consultar el servicio de productos",
    );
  }

  if (!respuesta.data || typeof respuesta.data !== "object") {
    throw new ErrorDeServicio(404, `Producto ${id} no encontrado`);
  }

  return respuesta.data;
}

function idValido(valor) {
  const id = aEntero(valor);
  return id > 0 ? id : null;
}

router.get("/ordenes", async (req, res) => {
  try {
    const { estado, estado_pago } = req.query;

    if (estado !== undefined && !ESTADOS.includes(estado)) {
      return res.status(400).json({
        error: `Estado inválido. Valores permitidos: ${ESTADOS.join(", ")}`,
      });
    }

    if (estado_pago !== undefined && !ESTADOS_PAGO.includes(estado_pago)) {
      return res.status(400).json({
        error: `Estado de pago inválido. Valores permitidos: ${ESTADOS_PAGO.join(", ")}`,
      });
    }

    var result = await ordenesModel.getOrdenes({ estado, estado_pago });

    res.json(result);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener órdenes",
    });
  }
});

router.get("/ordenes/:id", async (req, res) => {
  try {
    const id = req.params.id;

    // Obtener la orden
    const orden = await ordenesModel.getOrdenById(id);

    if (!orden || orden.length === 0) {
      return res.status(404).json({
        error: "Orden no encontrada",
      });
    }

    // Obtener el detalle de la orden
    const detalle = await ordenesModel.getDetalleOrden(id);

    // Agregar el detalle al objeto de la orden
    orden[0].detalle = detalle;

    res.json(orden[0]);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener la orden",
    });
  }
});

router.post("/ordenes", async (req, res) => {
  try {
    const productos = (req.body || {}).productos;

    if (!Array.isArray(productos) || productos.length === 0) {
      return res.status(400).json({
        error: "Debe enviar productos",
      });
    }

    if (productos.length > MAX_LINEAS) {
      return res.status(400).json({
        error: `Una orden no puede tener más de ${MAX_LINEAS} líneas`,
      });
    }

    // =========================================
    // Validar las líneas de la orden
    // =========================================
    const lineas = [];

    for (const item of productos) {
      if (
        !item ||
        item.producto_id === undefined ||
        item.cantidad === undefined
      ) {
        return res.status(400).json({
          error: "producto_id y cantidad son obligatorios",
        });
      }

      const producto_id = aEntero(item.producto_id);
      const cantidad = aEntero(item.cantidad);

      if (!(producto_id > 0)) {
        return res.status(400).json({
          error: "producto_id debe ser un número entero positivo",
        });
      }

      if (!(cantidad >= 1 && cantidad <= MAX_CANTIDAD)) {
        return res.status(400).json({
          error: `cantidad debe ser un número entero entre 1 y ${MAX_CANTIDAD}`,
        });
      }

      lineas.push({ producto_id, cantidad });
    }

    // =========================================
    // Obtener productos desde MS Productos (una consulta por producto distinto)
    // =========================================
    const ids = [...new Set(lineas.map((l) => l.producto_id))];
    const catalogo = new Map();

    await Promise.all(
      ids.map(async (id) => {
        catalogo.set(
          id,
          await obtenerProducto(id, req.headers.authorization),
        );
      }),
    );

    // =========================================
    // Calcular totales en centavos
    // =========================================
    let subtotalCentavos = 0;
    const detalleOrden = [];

    for (const linea of lineas) {
      const producto = catalogo.get(linea.producto_id);
      const precioCentavos = aCentavos(producto.precio);

      if (!Number.isFinite(precioCentavos) || precioCentavos < 0) {
        throw new ErrorDeServicio(
          502,
          `El producto ${linea.producto_id} tiene un precio inválido`,
        );
      }

      const subtotalLinea = precioCentavos * linea.cantidad;
      subtotalCentavos += subtotalLinea;

      detalleOrden.push({
        producto_id: linea.producto_id,
        nombre_producto: producto.nombre,
        precio_unitario: precioCentavos / 100,
        cantidad: linea.cantidad,
        subtotal: subtotalLinea / 100,
      });
    }

    const subtotalGeneral = subtotalCentavos / 100;

    // =========================================
    // Crear orden y detalle en una sola transacción
    // =========================================
    const { orden_id, codigo } = await ordenesModel.createOrdenConDetalle(
      subtotalGeneral,
      subtotalGeneral,
      detalleOrden,
    );

    res.status(201).json({
      mensaje: "Orden creada correctamente",
      orden_id: orden_id,
      codigo: codigo,
      estado: "PENDIENTE",
      estado_pago: "PENDIENTE",
      subtotal: subtotalGeneral,
      total: subtotalGeneral,
      productos: detalleOrden,
    });
  } catch (error) {
    if (error instanceof ErrorDeServicio) {
      return res.status(error.status).json({ error: error.message });
    }

    console.error(error);

    res.status(500).json({
      error: "Error al crear la orden",
    });
  }
});

router.patch("/ordenes/:id/estado", async (req, res) => {
  try {
    const id = idValido(req.params.id);
    const { estado } = req.body || {};

    if (!id) {
      return res.status(400).json({
        error: "Id de orden inválido",
      });
    }

    // Validar que se envíe un estado
    if (!estado) {
      return res.status(400).json({
        error: "El estado es obligatorio",
      });
    }

    // Validar estado
    if (!ESTADOS.includes(estado)) {
      return res.status(400).json({
        error: "Estado inválido",
      });
    }

    const ordenes = await ordenesModel.getOrdenById(id);

    if (!ordenes || ordenes.length === 0) {
      return res.status(404).json({
        error: "Orden no encontrada",
      });
    }

    const orden = ordenes[0];

    if (!TRANSICIONES[orden.estado].includes(estado)) {
      return res.status(409).json({
        error: `No se puede pasar una orden de ${orden.estado} a ${estado}`,
      });
    }

    if (
      estado === "ENTREGADA" &&
      REQUIERE_PAGO_PARA_ENTREGAR &&
      orden.estado_pago !== "PAGADA"
    ) {
      return res.status(409).json({
        error: "La orden no se puede entregar porque aún no está pagada",
      });
    }

    if (estado === "CANCELADA" && orden.estado_pago === "PAGADA") {
      return res.status(409).json({
        error: "No se puede cancelar una orden que ya está pagada",
      });
    }

    // El UPDATE vuelve a exigir las mismas condiciones, por si alguien más
    // modificó la orden entre la consulta de arriba y este cambio
    let pagoExigido;
    if (estado === "ENTREGADA" && REQUIERE_PAGO_PARA_ENTREGAR) {
      pagoExigido = "PAGADA";
    } else if (estado === "CANCELADA") {
      pagoExigido = "PENDIENTE";
    }

    const filas = await ordenesModel.cambiarEstado(
      id,
      orden.estado,
      estado,
      pagoExigido,
    );

    if (filas === 0) {
      return res.status(409).json({
        error: "La orden cambió mientras se actualizaba, consúltala de nuevo",
      });
    }

    res.json({
      mensaje: "Estado actualizado correctamente",
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al actualizar el estado de la orden",
    });
  }
});

// Lo usa el MS Facturación al emitir (PAGADA) o al deshacer (PENDIENTE) una factura
router.patch("/ordenes/:id/pago", async (req, res) => {
  try {
    const id = idValido(req.params.id);
    const { estado_pago } = req.body || {};

    if (!id) {
      return res.status(400).json({
        error: "Id de orden inválido",
      });
    }

    if (!estado_pago) {
      return res.status(400).json({
        error: "El estado de pago es obligatorio",
      });
    }

    if (!ESTADOS_PAGO.includes(estado_pago)) {
      return res.status(400).json({
        error: "Estado de pago inválido",
      });
    }

    const ordenes = await ordenesModel.getOrdenById(id);

    if (!ordenes || ordenes.length === 0) {
      return res.status(404).json({
        error: "Orden no encontrada",
      });
    }

    const orden = ordenes[0];

    if (estado_pago === "PAGADA") {
      if (orden.estado === "CANCELADA") {
        return res.status(409).json({
          error: "No se puede pagar una orden cancelada",
        });
      }

      if (orden.estado_pago === "PAGADA") {
        return res.status(409).json({
          error: "La orden ya está pagada",
        });
      }
    } else if (orden.estado_pago !== "PAGADA" || orden.estado !== "PENDIENTE") {
      return res.status(409).json({
        error:
          "Solo se puede revertir el pago de una orden pagada que aún no se ha entregado",
      });
    }

    const filas =
      estado_pago === "PAGADA"
        ? await ordenesModel.marcarPagada(id)
        : await ordenesModel.revertirPago(id);

    if (filas === 0) {
      return res.status(409).json({
        error: "La orden cambió mientras se actualizaba, consúltala de nuevo",
      });
    }

    res.json({
      mensaje: "Estado de pago actualizado correctamente",
      estado_pago,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al actualizar el pago de la orden",
    });
  }
});

module.exports = router;
