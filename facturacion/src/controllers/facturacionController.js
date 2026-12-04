const express = require("express");
const router = express.Router();
const axios = require("axios");

const idempotencyMiddleware = require("../middlewares/idempotency");
const idempotencyModel = require("../models/idempotencyModel");

const facturacionModel = require("../models/facturacionModel");
const { requireRol } = require("../middlewares/auth");

const METODOS_VALIDOS = ["EFECTIVO", "TARJETA", "TRANSFERENCIA"];
const MAX_PAGOS = 10;
// decimal(10,2) admite hasta 99.999.999,99; en pesos enteros el tope es este
const MAX_PESOS = 99999999;

// Error con un código HTTP asociado, para responder de forma clara
class ErrorDeServicio extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// En Colombia no se manejan centavos: todos los valores son pesos enteros.
// Acepta un número entero o un texto de solo dígitos ("25000"); lo demás es NaN.
function aPesos(valor) {
  let n = NaN;
  if (typeof valor === "number") n = valor;
  else if (typeof valor === "string" && /^\d+$/.test(valor.trim())) {
    n = Number(valor.trim());
  }
  return Number.isSafeInteger(n) ? n : NaN;
}

const formatoPesos = (n) => `$${n.toLocaleString("es-CO")}`;

// Traduce un error de axios al hablar con el MS Órdenes
function errorDeOrdenes(error) {
  const status = error.response?.status;
  const mensaje = error.response?.data?.error;

  if (status === 401) {
    return new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
  }
  if (status === 404) {
    return new ErrorDeServicio(404, mensaje || "Orden no encontrada");
  }
  if (status === 409) {
    return new ErrorDeServicio(
      409,
      mensaje || "La orden no se puede facturar en su estado actual",
    );
  }
  if (!error.response) {
    return new ErrorDeServicio(503, "El servicio de órdenes no está disponible");
  }
  return new ErrorDeServicio(502, "Error al consultar el servicio de órdenes");
}

const opcionesOrdenes = (authorization) => ({
  headers: { Authorization: authorization },
  timeout: 5000,
});

async function obtenerOrden(orden_id, authorization) {
  try {
    const respuesta = await axios.get(
      `${process.env.ORDENES_URL}/ordenes/${orden_id}`,
      opcionesOrdenes(authorization),
    );
    if (!respuesta.data || typeof respuesta.data !== "object") {
      throw new ErrorDeServicio(404, "Orden no encontrada");
    }
    return respuesta.data;
  } catch (error) {
    if (error instanceof ErrorDeServicio) throw error;
    throw errorDeOrdenes(error);
  }
}

// Cambia el estado de pago de la orden en el MS Órdenes. Lanza el error de axios si
// falla: el que llama decide qué hacer. Al marcar PAGADA se envía el subtotal cobrado:
// si la orden cambió mientras tanto (le agregaron productos), órdenes lo rechaza con 409.
async function cambiarPagoEnOrdenes(
  orden_id,
  estado_pago,
  authorization,
  subtotal,
) {
  const cuerpo = { estado_pago };
  if (subtotal !== undefined) cuerpo.subtotal = subtotal;

  await axios.patch(
    `${process.env.ORDENES_URL}/ordenes/${orden_id}/pago`,
    cuerpo,
    opcionesOrdenes(authorization),
  );
}

// Deshace el pago marcado en órdenes. No lanza errores: si no se logra, deja un
// aviso claro en el log para corregirlo a mano (la orden quedaría PAGADA sin factura).
async function revertirPagoEnOrdenes(orden_id, authorization) {
  try {
    await cambiarPagoEnOrdenes(orden_id, "PENDIENTE", authorization);
  } catch (error) {
    console.error(
      `[CRITICO] No se pudo revertir el pago de la orden ${orden_id} en el MS Órdenes. ` +
        `Quedó PAGADA sin factura y hay que corregirla a mano.`,
      error.response?.data || error.message,
    );
  }
}

async function marcarOrdenPagada(orden_id, authorization, subtotal) {
  try {
    await cambiarPagoEnOrdenes(orden_id, "PAGADA", authorization, subtotal);
  } catch (error) {
    // Sin respuesta o error del servidor: no sabemos si alcanzó a marcarla.
    // Se intenta revertir para no dejar la orden pagada sin factura.
    if (!error.response || error.response.status >= 500) {
      await revertirPagoEnOrdenes(orden_id, authorization);
    }
    throw errorDeOrdenes(error);
  }
}

// Turno abierto de quien cobra (MS Turnos). Sin turno abierto no se puede cobrar:
// así todo el dinero queda dentro de un cierre de caja.
async function obtenerTurnoAbierto(authorization) {
  try {
    const respuesta = await axios.get(`${process.env.TURNOS_URL}/turnos/actual`, {
      headers: { Authorization: authorization },
      timeout: 5000,
    });
    return respuesta.data?.turno || null;
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de turnos no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar el turno");
  }
}

// =====================================
// Obtener todas las facturas
// =====================================
router.get("/facturas", async (req, res) => {
  try {
    const result = await facturacionModel.getFacturas();

    res.json(result);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las facturas",
    });
  }
});

// =====================================
// Obtener una factura por ID
// =====================================
router.get("/facturas/:id", async (req, res) => {
  try {
    const id = req.params.id;

    const factura = await facturacionModel.getFacturaById(id);

    if (!factura) {
      return res.status(404).json({
        error: "Factura no encontrada",
      });
    }

    res.json(factura);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener la factura",
    });
  }
});

// =====================================
// Crear factura
// =====================================
router.post("/facturas", idempotencyMiddleware, async (req, res) => {
  const authorization = req.headers.authorization;

  try {
    const { orden_id: ordenIdBruto, propina, pagos } = req.body || {};

    // =====================================
    // Validar la petición
    // =====================================
    const orden_id = aPesos(ordenIdBruto);

    if (!(orden_id > 0) || !Array.isArray(pagos) || pagos.length === 0) {
      return res.status(400).json({
        error: "orden_id y pagos son obligatorios",
      });
    }

    if (pagos.length > MAX_PAGOS) {
      return res.status(400).json({
        error: `Una factura no puede tener más de ${MAX_PAGOS} pagos`,
      });
    }

    let valorPropina = 0;

    if (propina !== undefined && propina !== null && propina !== "") {
      valorPropina = aPesos(propina);

      if (!(valorPropina >= 0 && valorPropina <= MAX_PESOS)) {
        return res.status(400).json({
          error: "La propina debe ser un valor entero en pesos (sin decimales)",
        });
      }
    }

    const pagosValidados = [];
    let sumaPagos = 0;

    for (const pago of pagos) {
      if (!pago || !METODOS_VALIDOS.includes(pago.metodo_pago)) {
        return res.status(400).json({
          error: `Método de pago inválido: ${pago?.metodo_pago}`,
        });
      }

      const valor = aPesos(pago.valor);

      if (!(valor > 0 && valor <= MAX_PESOS)) {
        return res.status(400).json({
          error:
            "Todos los pagos deben ser valores enteros en pesos (sin decimales) mayores que cero",
        });
      }

      pagosValidados.push({ metodo_pago: pago.metodo_pago, valor });
      sumaPagos += valor;
    }

    // =====================================
    // Verificar si la orden ya fue facturada
    // =====================================
    const facturaExistente =
      await facturacionModel.getFacturaByOrdenId(orden_id);

    if (facturaExistente.length > 0) {
      return res.status(409).json({
        error: "La orden ya fue facturada",
      });
    }

    // =====================================
    // Obtener la orden desde MS Órdenes y revisar su estado
    // =====================================
    const orden = await obtenerOrden(orden_id, authorization);

    if (orden.estado === "CANCELADA") {
      return res.status(409).json({
        error: "No se puede facturar una orden cancelada",
      });
    }

    if (orden.estado_pago === "PAGADA") {
      return res.status(409).json({
        error: "La orden ya está pagada",
      });
    }

    const subtotal = aPesos(Number(orden.subtotal));

    if (!(subtotal >= 0)) {
      return res.status(502).json({
        error: "El subtotal de la orden no es un valor entero en pesos",
      });
    }

    const total = subtotal + valorPropina;

    if (total > MAX_PESOS) {
      return res.status(400).json({
        error: "El total de la factura es demasiado grande",
      });
    }

    // =====================================
    // Validar suma de pagos
    // =====================================
    if (sumaPagos !== total) {
      return res.status(400).json({
        error:
          `La suma de los pagos (${formatoPesos(sumaPagos)}) no coincide ` +
          `con el total de la factura (${formatoPesos(total)})`,
      });
    }

    // =====================================
    // Hay que tener un turno abierto para cobrar
    // =====================================
    const turno = await obtenerTurnoAbierto(authorization);

    if (!turno) {
      return res.status(409).json({
        error: "No tienes un turno abierto. Abre tu turno para poder cobrar",
        codigo: "SIN_TURNO",
      });
    }

    // =====================================
    // Emitir factura (transacción) y marcar la orden como pagada
    // =====================================
    const respuesta = await facturacionModel.emitirFactura(
      {
        orden_id,
        turno_id: turno.id,
        usuario_id: req.usuario.sub,
        subtotal,
        propina: valorPropina,
        total,
        pagos: pagosValidados,
        idempotencyKey: req.idempotencyKey,
        endpoint: req.originalUrl,
      },
      {
        confirmarExterno: async ({ factura_id, codigo }) => {
          await marcarOrdenPagada(orden_id, authorization, subtotal);

          return {
            mensaje: "Factura creada correctamente",
            factura_id,
            codigo,
            subtotal,
            propina: valorPropina,
            total,
            pagos: pagosValidados,
          };
        },
        deshacerExterno: () => revertirPagoEnOrdenes(orden_id, authorization),
      },
    );

    res.status(201).json(respuesta);
  } catch (error) {
    if (error instanceof ErrorDeServicio) {
      return res.status(error.status).json({ error: error.message });
    }

    // Misma clave de idempotencia usada al mismo tiempo: se devuelve la respuesta guardada
    if (error instanceof facturacionModel.ClaveDuplicadaError) {
      try {
        const guardada = await idempotencyModel.getKey(req.idempotencyKey);
        if (guardada.length > 0) {
          return res.status(200).json(JSON.parse(guardada[0].response));
        }
      } catch (errorLectura) {
        console.error(errorLectura);
      }
      return res.status(409).json({
        error: "Ya hay una petición en curso con esta clave, intenta de nuevo",
      });
    }

    // Otra petición facturó la misma orden al mismo tiempo
    if (error instanceof facturacionModel.OrdenYaFacturadaError) {
      return res.status(409).json({
        error: "La orden ya fue facturada",
      });
    }

    console.error(error);

    res.status(500).json({
      error: "Error al crear la factura",
    });
  }
});

// =========================================
// Resumen de ventas (solo ADMIN)
// GET /reportes/resumen?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
// Sin fechas: el dia de hoy. Con solo "desde": solo ese dia. Con las dos: el rango completo.
// =========================================
// Da forma al resumen que devuelve el modelo: todos los métodos aparecen, aunque no
// hayan tenido ventas, y los valores salen como números.
function formatearResumen({ totales, porMetodo, lista }) {
  const metodos = {};
  for (const metodo of METODOS_VALIDOS) {
    metodos[metodo] = { total: 0, pagos: 0, facturas: 0 };
  }
  for (const fila of porMetodo) {
    metodos[fila.metodo_pago] = {
      total: Number(fila.total),
      pagos: Number(fila.pagos),
      facturas: Number(fila.facturas),
    };
  }

  return {
    facturas: Number(totales.facturas),
    subtotal: Number(totales.subtotal),
    propinas: Number(totales.propinas),
    total: Number(totales.total),
    por_metodo: metodos,
    lista: lista.map((f) => ({
      id: Number(f.id),
      codigo: f.codigo,
      orden_id: Number(f.orden_id),
      subtotal: Number(f.subtotal),
      propina: Number(f.propina),
      total: Number(f.total),
      fecha_facturacion: f.fecha_facturacion,
      pagos: (f.pagos || []).map((p) => ({
        metodo_pago: p.metodo_pago,
        valor: Number(p.valor),
      })),
    })),
  };
}

const MAX_DIAS_REPORTE = 366;

// Valida un texto YYYY-MM-DD y que sea una fecha real (no 2026-02-31)
function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

router.get("/reportes/resumen", requireRol("ADMIN"), async (req, res) => {
  try {
    const hoy = await facturacionModel.getFechaHoy();
    const desde = req.query.desde !== undefined ? req.query.desde : hoy;
    const hasta = req.query.hasta !== undefined ? req.query.hasta : desde;

    if (!fechaValida(desde) || !fechaValida(hasta)) {
      return res.status(400).json({
        error: "Las fechas deben tener el formato AAAA-MM-DD",
      });
    }

    if (desde > hasta) {
      return res.status(400).json({
        error: "La fecha inicial no puede ser posterior a la final",
      });
    }

    const dias =
      (new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000 + 1;

    if (dias > MAX_DIAS_REPORTE) {
      return res.status(400).json({
        error: `El rango no puede pasar de ${MAX_DIAS_REPORTE} días`,
      });
    }

    const resumen = await facturacionModel.getResumenVentas(desde, hasta);

    res.json({ desde, hasta, ...formatearResumen(resumen) });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener el resumen de ventas",
    });
  }
});

// =========================================
// Ventas de un turno
// GET /reportes/turno/:id
// El ADMIN ve cualquier turno; un cajero solo las facturas que cobró él.
// =========================================
router.get("/reportes/turno/:id", async (req, res) => {
  try {
    const turnoId = aPesos(req.params.id);

    if (!(turnoId > 0)) {
      return res.status(400).json({ error: "Id de turno inválido" });
    }

    const filtro = { turnoId };
    if (req.usuario.rol !== "ADMIN") {
      filtro.usuarioId = req.usuario.sub;
    }

    const resumen = await facturacionModel.getResumen(filtro);

    res.json({ turno_id: turnoId, ...formatearResumen(resumen) });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las ventas del turno",
    });
  }
});

// =========================================
// Mis ventas de hoy (cualquier usuario con sesión: solo lo que cobró él)
// GET /reportes/mis-ventas
// =========================================
router.get("/reportes/mis-ventas", async (req, res) => {
  try {
    const hoy = await facturacionModel.getFechaHoy();

    const resumen = await facturacionModel.getResumen({
      desde: hoy,
      hasta: hoy,
      usuarioId: req.usuario.sub,
    });

    res.json({ fecha: hoy, ...formatearResumen(resumen) });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener tus ventas del día",
    });
  }
});

module.exports = router;
