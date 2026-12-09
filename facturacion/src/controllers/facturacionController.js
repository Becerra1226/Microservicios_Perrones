const express = require("express");
const router = express.Router();
const axios = require("axios");

const idempotencyMiddleware = require("../middlewares/idempotency");
const idempotencyModel = require("../models/idempotencyModel");

const facturacionModel = require("../models/facturacionModel");
const { requireRol } = require("../middlewares/auth");
const {
  METODOS_VALIDOS,
  MAX_PESOS,
  ErrorDeServicio,
  aPesos,
  formatoPesos,
  opcionesOrdenes,
  obtenerOrden,
  obtenerTurnoAbierto,
  errorDeOrdenes,
} = require("../utils/servicios");

const MAX_PAGOS = 10;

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

// =====================================
// Obtener todas las facturas
// El ADMIN ve todas; un cajero, solo las que cobró él.
// =====================================
router.get("/facturas", async (req, res) => {
  try {
    const result = await facturacionModel.getFacturas();

    if (req.usuario.rol === "ADMIN") {
      return res.json(result);
    }

    res.json(result.filter((f) => String(f.usuario_id) === String(req.usuario.sub)));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las facturas",
    });
  }
});

// =====================================
// La factura de una orden (para pedir una devolución desde la pantalla de pedidos)
// El ADMIN ve cualquiera; un cajero, solo la que cobró él.
// =====================================
router.get("/facturas/orden/:orden_id", async (req, res) => {
  try {
    const ordenId = aPesos(req.params.orden_id);
    if (!(ordenId > 0)) {
      return res.status(400).json({ error: "orden_id inválido" });
    }

    const filas = await facturacionModel.getFacturaByOrdenId(ordenId);
    const factura = filas[0];
    if (!factura) {
      return res.status(404).json({ error: "Esta orden todavía no tiene factura" });
    }

    const esAdmin = req.usuario.rol === "ADMIN";
    if (!esAdmin && String(factura.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({ error: "Solo puedes pedir cambios sobre las ventas que cobraste tú" });
    }

    res.json({
      id: Number(factura.id),
      codigo: factura.codigo,
      orden_id: Number(factura.orden_id),
      total: Number(factura.total),
      estado: factura.estado || "EMITIDA",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Error al consultar la factura de la orden" });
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

    // Un cajero solo ve las ventas que cobró él (las viejas sin cajero, solo el ADMIN)
    if (req.usuario.rol !== "ADMIN" && String(factura.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({
        error: "Solo puedes ver las ventas que cobraste tú",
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
function formatearResumen({ totales, porMetodo, lista, devoluciones, cambios, pendientes }) {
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

  // Dinero devuelto a clientes (anulaciones y devoluciones parciales ya confirmadas)
  const devueltoPorMetodo = {};
  for (const metodo of METODOS_VALIDOS) {
    devueltoPorMetodo[metodo] = { total: 0, cantidad: 0 };
  }
  for (const fila of devoluciones?.porMetodo || []) {
    devueltoPorMetodo[fila.metodo_pago] = {
      total: Number(fila.total),
      cantidad: Number(fila.cantidad),
    };
  }
  const listaDevoluciones = (devoluciones?.lista || []).map((d) => ({
    id: Number(d.id),
    factura_id: Number(d.factura_id),
    factura_codigo: d.factura_codigo,
    tipo: d.tipo,
    motivo: d.motivo,
    valor: Number(d.valor_devolver),
    metodo_devolucion: d.metodo_devolucion,
    devuelto_en: d.devuelto_en,
    devuelto_por_nombre: d.devuelto_por_nombre,
  }));

  // Cambios de producto: el excedente cobrado entra como venta del método con que se cobró y la
  // diferencia entregada como devolución del método con que se entregó. Así el efectivo esperado
  // y el datáfono del turno cuadran sin que haya que tocar ninguna factura.
  let excedenteTotal = 0;
  let devueltoCambiosTotal = 0;
  for (const fila of cambios?.porMetodo || []) {
    const excedente = Number(fila.excedente);
    const devuelto = Number(fila.devuelto);
    excedenteTotal += excedente;
    devueltoCambiosTotal += devuelto;
    metodos[fila.metodo_pago].total += excedente;
    metodos[fila.metodo_pago].pagos += Number(fila.excedentes);
    devueltoPorMetodo[fila.metodo_pago].total += devuelto;
    devueltoPorMetodo[fila.metodo_pago].cantidad += Number(fila.devueltos);
  }

  const listaCambios = (cambios?.lista || []).map((c) => {
    const detalle = typeof c.detalle === "string" ? JSON.parse(c.detalle) : c.detalle;
    return {
      id: Number(c.id),
      factura_id: Number(c.factura_id),
      factura_codigo: c.factura_codigo,
      motivo: c.motivo,
      anterior: detalle?.anterior?.nombre || null,
      nuevo: detalle?.nuevo?.nombre || null,
      cantidad: detalle?.cantidad ?? null,
      valor_excedente: Number(c.valor_excedente),
      valor_devuelto: Number(c.valor_devuelto),
      metodo_pago: c.metodo_pago,
      creado_en: c.creado_en,
      usuario_nombre: c.usuario_nombre,
    };
  });

  // La diferencia entregada también aparece entre las devoluciones del turno
  for (const c of listaCambios) {
    if (c.valor_devuelto > 0) {
      listaDevoluciones.push({
        id: `cambio-${c.id}`,
        factura_id: c.factura_id,
        factura_codigo: c.factura_codigo,
        tipo: "CAMBIO_PRODUCTO",
        motivo: `Cambio de ${c.anterior} por ${c.nuevo}`,
        valor: c.valor_devuelto,
        metodo_devolucion: c.metodo_pago,
        devuelto_en: c.creado_en,
        devuelto_por_nombre: c.usuario_nombre,
      });
    }
  }

  return {
    facturas: Number(totales.facturas),
    subtotal: Number(totales.subtotal) + excedenteTotal,
    propinas: Number(totales.propinas),
    total: Number(totales.total) + excedenteTotal,
    por_metodo: metodos,
    devoluciones: {
      total: listaDevoluciones.reduce((suma, d) => suma + d.valor, 0),
      cantidad: Object.values(devueltoPorMetodo).reduce((suma, m) => suma + m.cantidad, 0),
      por_metodo: devueltoPorMetodo,
      lista: listaDevoluciones,
    },
    cambios: {
      cantidad: listaCambios.length,
      excedente: excedenteTotal,
      devuelto: devueltoCambiosTotal,
      lista: listaCambios,
    },
    solicitudes_pendientes: Number(pendientes || 0),
    lista: lista.map((f) => ({
      id: Number(f.id),
      codigo: f.codigo,
      orden_id: Number(f.orden_id),
      subtotal: Number(f.subtotal),
      propina: Number(f.propina),
      total: Number(f.total),
      estado: f.estado || "EMITIDA",
      fecha_facturacion: f.fecha_facturacion,
      pagos: (f.pagos || []).map((p) => ({
        metodo_pago: p.metodo_pago,
        valor: Number(p.valor),
      })),
      cambios: (f.cambios || []).map((c) => ({
        id: Number(c.id),
        valor_excedente: Number(c.valor_excedente),
        valor_devuelto: Number(c.valor_devuelto),
      })),
      solicitudes: (f.solicitudes || []).map((s) => ({
        id: Number(s.id),
        tipo: s.tipo,
        estado: s.estado,
        valor_devolver: Number(s.valor_devolver),
        devuelto: Boolean(s.devuelto),
        aplicada: Boolean(s.aplicada),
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

// Lee y valida ?desde&hasta (sin fechas: hoy; solo "desde": ese día). Devuelve { desde, hasta } o { error }.
function leerRango(query, hoy, maxDias) {
  const desde = query.desde !== undefined ? query.desde : hoy;
  const hasta = query.hasta !== undefined ? query.hasta : desde;

  if (!fechaValida(desde) || !fechaValida(hasta)) {
    return { error: "Las fechas deben tener el formato AAAA-MM-DD" };
  }
  if (desde > hasta) {
    return { error: "La fecha inicial no puede ser posterior a la final" };
  }
  const dias = (new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000 + 1;
  if (dias > maxDias) {
    return { error: `El rango no puede pasar de ${maxDias} días` };
  }
  return { desde, hasta, dias };
}

router.get("/reportes/resumen", requireRol("ADMIN"), async (req, res) => {
  try {
    const hoy = await facturacionModel.getFechaHoy();
    const rango = leerRango(req.query, hoy, MAX_DIAS_REPORTE);
    if (rango.error) return res.status(400).json({ error: rango.error });
    const { desde, hasta } = rango;

    // ?usuario_id=N: solo lo que cobró ese cajero (sin él, el de todos)
    let usuarioId;
    if (req.query.usuario_id !== undefined) {
      usuarioId = Number(req.query.usuario_id);
      if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
        return res.status(400).json({ error: "El cajero indicado no es válido" });
      }
    }

    const resumen = await facturacionModel.getResumen({ desde, hasta, usuarioId });

    res.json({ desde, hasta, ...(usuarioId ? { usuario_id: usuarioId } : {}), ...formatearResumen(resumen) });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener el resumen de ventas",
    });
  }
});

// =========================================
// Ventas día por día de un rango (solo ADMIN), para compararlas con los gastos
// GET /reportes/por-dia?desde&hasta  ->  { desde, hasta, dias: [{ fecha, facturas, ventas, propinas, devuelto }] }
// "ventas" = productos vendidos sin propina (más el excedente de los cambios); "devuelto" = dinero entregado
// a clientes ese día (anulaciones, devoluciones y diferencia de cambios). Salen todos los días del rango.
// =========================================
router.get("/reportes/por-dia", requireRol("ADMIN"), async (req, res) => {
  try {
    const hoy = await facturacionModel.getFechaHoy();
    const rango = leerRango(req.query, hoy, MAX_DIAS_REPORTE);
    if (rango.error) return res.status(400).json({ error: rango.error });
    const { desde, hasta } = rango;

    const datos = await facturacionModel.getVentasPorDia(desde, hasta);

    const dias = [];
    const porFecha = {};
    for (
      let t = new Date(`${desde}T00:00:00Z`).getTime();
      t <= new Date(`${hasta}T00:00:00Z`).getTime();
      t += 86400000
    ) {
      const dia = { fecha: new Date(t).toISOString().slice(0, 10), facturas: 0, ventas: 0, propinas: 0, devuelto: 0 };
      porFecha[dia.fecha] = dia;
      dias.push(dia);
    }
    for (const f of datos.facturas) {
      const dia = porFecha[f.fecha];
      if (!dia) continue;
      dia.facturas += Number(f.facturas);
      dia.ventas += Number(f.subtotal);
      dia.propinas += Number(f.propinas);
    }
    for (const c of datos.cambios) {
      const dia = porFecha[c.fecha];
      if (!dia) continue;
      dia.ventas += Number(c.excedente);
      dia.devuelto += Number(c.devuelto);
    }
    for (const d of datos.devoluciones) {
      const dia = porFecha[d.fecha];
      if (dia) dia.devuelto += Number(d.devuelto);
    }

    res.json({ desde, hasta, dias });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las ventas por día",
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
// Mis ventas (cualquier usuario con sesión: solo lo que cobró él, nunca las de otro)
// GET /reportes/mis-ventas?desde&hasta   Sin fechas: hoy. Máximo 31 días seguidos.
// =========================================
const MAX_DIAS_MIS_VENTAS = 31;

router.get("/reportes/mis-ventas", async (req, res) => {
  try {
    const hoy = await facturacionModel.getFechaHoy();
    const rango = leerRango(req.query, hoy, MAX_DIAS_MIS_VENTAS);
    if (rango.error) return res.status(400).json({ error: rango.error });

    // El usuario sale siempre del token: no hay forma de pedir las ventas de otro por aquí
    const resumen = await facturacionModel.getResumen({
      desde: rango.desde,
      hasta: rango.hasta,
      usuarioId: req.usuario.sub,
    });

    res.json({ fecha: rango.desde, desde: rango.desde, hasta: rango.hasta, ...formatearResumen(resumen) });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener tus ventas del día",
    });
  }
});

module.exports = router;
