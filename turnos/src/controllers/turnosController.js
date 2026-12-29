const express = require("express");
const router = express.Router();
const axios = require("axios");

const turnosModel = require("../models/turnosModel");
const { requireRol } = require("../middlewares/auth");
const { auditar } = require("../utils/auditoria");
const { aPesos, validarConteo, MAX_PESOS } = require("../utils/denominaciones");

const MAX_NOTAS = 255;
const MAX_COMPROBANTES = 500;
const MAX_GASTOS = 200;
const MIN_MOTIVO_GASTO = 3;
const MAX_BORRADOR = 20000; // caracteres del JSON del borrador del cierre
const METODOS_GASTO = ["EFECTIVO", "TARJETA", "TRANSFERENCIA"];

// Error con un código HTTP asociado, para responder de forma clara
class ErrorDeServicio extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const nombreDe = (usuario) => usuario.nombre || usuario.correo || "Usuario";

// Convierte una fila de la base en lo que se envía al cliente (números reales, JSON ya leído)
function darFormato(fila) {
  if (!fila) return null;

  const numero = (v) => (v === null || v === undefined ? null : Number(v));
  const json = (v) => {
    if (v === null || v === undefined) return null;
    return typeof v === "string" ? JSON.parse(v) : v;
  };

  return {
    id: Number(fila.id),
    usuario_id: Number(fila.usuario_id),
    usuario_nombre: fila.usuario_nombre,
    estado: fila.estado,
    base_efectivo: numero(fila.base_efectivo),
    conteo_apertura: json(fila.conteo_apertura),
    base_esperada: numero(fila.base_esperada),
    diferencia_apertura: numero(fila.diferencia_apertura),
    nota_apertura: fila.nota_apertura,
    abierto_en: fila.abierto_en,
    cerrado_en: fila.cerrado_en,
    cerrado_por: fila.cerrado_por,
    facturas: numero(fila.facturas),
    total_ventas: numero(fila.total_ventas),
    total_propinas: numero(fila.total_propinas),
    ventas_efectivo: numero(fila.ventas_efectivo),
    ventas_tarjeta: numero(fila.ventas_tarjeta),
    ventas_transferencia: numero(fila.ventas_transferencia),
    incluye_base: fila.incluye_base === null ? null : Boolean(fila.incluye_base),
    efectivo_esperado: numero(fila.efectivo_esperado),
    efectivo_contado: numero(fila.efectivo_contado),
    diferencia: numero(fila.diferencia),
    efectivo_deja: numero(fila.efectivo_deja),
    efectivo_retirado: numero(fila.efectivo_retirado),
    comprobantes_total: numero(fila.comprobantes_total),
    comprobantes_cantidad: numero(fila.comprobantes_cantidad),
    comprobantes_nota: fila.comprobantes_nota ?? null,
    datafono_total: numero(fila.datafono_total),
    devoluciones_efectivo: numero(fila.devoluciones_efectivo),
    devoluciones_tarjeta: numero(fila.devoluciones_tarjeta),
    devoluciones_transferencia: numero(fila.devoluciones_transferencia),
    solicitudes_pendientes: numero(fila.solicitudes_pendientes),
    gastos_efectivo: numero(fila.gastos_efectivo),
    gastos_tarjeta: numero(fila.gastos_tarjeta),
    gastos_transferencia: numero(fila.gastos_transferencia),
    gastos_cantidad: numero(fila.gastos_cantidad),
    retiros_efectivo: numero(fila.retiros_efectivo),
    ingresos_efectivo: numero(fila.ingresos_efectivo),
    movimientos_efectivo_cantidad: numero(fila.movimientos_efectivo_cantidad),
    devoluciones_apartadas: numero(fila.devoluciones_apartadas),
    devoluciones_apartadas_cantidad: numero(fila.devoluciones_apartadas_cantidad),
    borrador_guardado_en: fila.borrador_actualizado_en || null,
    conteo_cierre: json(fila.conteo_cierre),
    notas: fila.notas,
  };
}

// Pide al MS Facturación las ventas de un turno (reenvía el token de quien consulta)
async function obtenerResumenDeTurno(turno_id, authorization) {
  try {
    const respuesta = await axios.get(
      `${process.env.FACTURACION_URL}/reportes/turno/${turno_id}`,
      { headers: { Authorization: authorization }, timeout: 5000 },
    );
    return respuesta.data;
  } catch (error) {
    const status = error.response?.status;
    if (status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de facturación no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar las ventas del turno");
  }
}

// Pedidos abiertos (por preparar, entregar o cobrar), de cualquier mesa o del mostrador.
// Con alguno abierto no se puede cerrar un turno: hay que entregarlo, cobrarlo o cancelarlo con su motivo.
async function obtenerPedidosAbiertos(authorization) {
  try {
    const respuesta = await axios.get(`${process.env.ORDENES_URL}/ordenes/abiertas`, {
      headers: { Authorization: authorization },
      timeout: 5000,
    });
    return (Array.isArray(respuesta.data) ? respuesta.data : []).map((o) => ({
      id: Number(o.id),
      codigo: o.codigo,
      mesa: o.mesa === null || o.mesa === undefined ? null : Number(o.mesa),
      mesa_nombre: o.mesa_nombre || null,
      estado: o.estado,
      estado_pago: o.estado_pago,
      paga_al_final: Boolean(o.paga_al_final),
      subtotal: Number(o.subtotal),
    }));
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de órdenes no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar los pedidos abiertos");
  }
}

// Devoluciones aprobadas que todavía no se han entregado al cliente (de cualquier turno).
// Ese dinero hay que dejarlo apartado en la caja: el cajero del siguiente turno lo entrega.
async function obtenerPorEntregar(authorization) {
  try {
    const respuesta = await axios.get(`${process.env.FACTURACION_URL}/solicitudes/por-entregar`, {
      headers: { Authorization: authorization },
      timeout: 5000,
    });
    const datos = respuesta.data || {};
    return {
      cantidad: Number(datos.cantidad || 0),
      total: Number(datos.total || 0),
      lista: Array.isArray(datos.lista) ? datos.lista : [],
    };
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de facturación no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar las devoluciones por entregar");
  }
}

// Pedidos y productos que canceló el cajero dueño del turno mientras estuvo abierto
// (con su motivo), tomados del MS Órdenes.
async function obtenerCancelacionesDeTurno(turno, authorization) {
  try {
    const hasta = turno.cerrado_en ? new Date(turno.cerrado_en) : new Date();
    const respuesta = await axios.get(`${process.env.ORDENES_URL}/cancelaciones/turno`, {
      headers: { Authorization: authorization },
      params: {
        desde: new Date(turno.abierto_en).toISOString(),
        hasta: hasta.toISOString(),
        usuario_id: turno.usuario_id,
      },
      timeout: 5000,
    });
    const lista = Array.isArray(respuesta.data) ? respuesta.data : [];
    return {
      cantidad: lista.length,
      total: lista.reduce((suma, c) => suma + Number(c.valor || 0), 0),
      lista,
    };
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de órdenes no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar las cancelaciones del turno");
  }
}

// Texto para el aviso: "Mesa 2, Mesa 5, ORD-000123" (máximo 8 nombres)
function nombrarPedidos(pedidos) {
  const nombres = pedidos.map((p) => p.mesa_nombre || (p.mesa ? `Mesa ${p.mesa}` : p.codigo));
  const visibles = nombres.slice(0, 8).join(", ");
  return nombres.length > 8 ? `${visibles} y ${nombres.length - 8} más` : visibles;
}

// Dinero devuelto a clientes en este turno, por método (anulaciones y devoluciones ya confirmadas)
const devuelto = (resumen, metodo) =>
  Number(resumen.devoluciones?.por_metodo?.[metodo]?.total || 0);

// Lo que debería haber en la caja: las ventas en efectivo, más la base si el conteo la incluye,
// menos el efectivo que se devolvió a clientes y el que salió en gastos durante el turno,
// menos los retiros y más los ingresos de efectivo anotados en el turno
const efectivoEsperado = (turno, resumen, incluyeBase, gastos, movimientos) =>
  Number(resumen.por_metodo?.EFECTIVO?.total || 0) +
  (incluyeBase ? Number(turno.base_efectivo) : 0) -
  devuelto(resumen, "EFECTIVO") -
  Number(gastos?.por_metodo?.EFECTIVO?.total || 0) -
  Number(movimientos?.retiros?.total || 0) +
  Number(movimientos?.ingresos?.total || 0);

// Lo que dejó en la caja el último turno cerrado (esa es la base que debería haber al abrir)
async function infoApertura() {
  const ultimo = await turnosModel.getUltimoCierre();
  if (!ultimo || ultimo.efectivo_deja === null || ultimo.efectivo_deja === undefined) {
    return { esperada: null, anterior: null };
  }
  return {
    esperada: Number(ultimo.efectivo_deja),
    anterior: {
      id: Number(ultimo.id),
      usuario_nombre: ultimo.usuario_nombre,
      cerrado_en: ultimo.cerrado_en,
    },
  };
}

// Comprobantes de un turno: cantidad, suma y lista
async function resumenComprobantes(turno_id) {
  const filas = await turnosModel.getComprobantes(turno_id);
  const lista = filas.map((c) => ({
    id: Number(c.id),
    valor: Number(c.valor),
    creado_en: c.creado_en,
  }));
  return {
    cantidad: lista.length,
    total: lista.reduce((suma, c) => suma + c.valor, 0),
    lista,
  };
}

// Gastos de un turno: lista, suma y total por método (solo los de EFECTIVO salen de la caja)
async function resumenGastos(turno_id) {
  const filas = await turnosModel.getGastos(turno_id);
  const lista = filas.map((g) => ({
    id: Number(g.id),
    motivo: g.motivo,
    valor: Number(g.valor),
    metodo_pago: g.metodo_pago,
    categoria_id: g.categoria_id === null || g.categoria_id === undefined ? null : Number(g.categoria_id),
    categoria: g.categoria || null,
    registrado_por: g.registrado_por,
    creado_en: g.creado_en,
  }));
  const por_metodo = {};
  for (const metodo of METODOS_GASTO) por_metodo[metodo] = { total: 0, cantidad: 0 };
  for (const g of lista) {
    por_metodo[g.metodo_pago].total += g.valor;
    por_metodo[g.metodo_pago].cantidad += 1;
  }
  return {
    cantidad: lista.length,
    total: lista.reduce((suma, g) => suma + g.valor, 0),
    por_metodo,
    lista,
  };
}

// Retiros e ingresos de efectivo del turno: { cantidad, retiros, ingresos, neto, lista }
async function resumenMovimientosEfectivo(turno_id) {
  const lista = (await turnosModel.getMovimientosEfectivo(turno_id)).map((m) => ({
    id: Number(m.id),
    tipo: m.tipo,
    motivo: m.motivo,
    valor: Number(m.valor),
    registrado_por: m.registrado_por,
    creado_en: m.creado_en,
  }));
  const suma = (tipo) => {
    const filas = lista.filter((m) => m.tipo === tipo);
    return { total: filas.reduce((s, m) => s + m.valor, 0), cantidad: filas.length };
  };
  const retiros = suma("RETIRO");
  const ingresos = suma("INGRESO");
  return { cantidad: lista.length, retiros, ingresos, neto: ingresos.total - retiros.total, lista };
}

// Texto opcional de hasta MAX_NOTAS caracteres: devuelve { texto } o { error }
const MIN_NOTA_COMPROBANTES = 3;

function validarTexto(valor, nombre) {
  if (valor === undefined || valor === null) return { texto: null };
  if (typeof valor !== "string" || valor.trim().length > MAX_NOTAS) {
    return { error: `${nombre} debe ser un texto de máximo ${MAX_NOTAS} caracteres` };
  }
  return { texto: valor.trim() || null };
}

// El total que el cajero lee en el cierre del datáfono. Es OBLIGATORIO (quien revisa los cuadres
// lo necesita para comparar); si no hubo ventas con tarjeta se escribe 0. Devuelve { total } o { error }.
function validarDatafono(cuerpo) {
  const valor = cuerpo.datafono_total;
  if (valor === undefined || valor === null || valor === "") {
    return {
      error:
        "Escribe el total que dice el datáfono (si no hubo ventas con tarjeta, escribe 0)",
    };
  }

  const total = aPesos(valor);
  if (!(total >= 0 && total <= MAX_PESOS)) {
    return {
      error: "El total del datáfono debe ser un entero en pesos (sin decimales)",
    };
  }
  return { total };
}

function validarId(valor) {
  const id = aPesos(valor);
  return id > 0 ? id : null;
}

function responderError(res, error, mensaje) {
  if (error instanceof ErrorDeServicio) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: mensaje });
}

// =====================================
// Mi turno abierto (o null). Lo usa Facturación para saber si se puede cobrar.
// =====================================
router.get("/turnos/actual", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    res.json({ turno: darFormato(turno) });
  } catch (error) {
    responderError(res, error, "Error al consultar el turno");
  }
});

// =====================================
// Cuadre en vivo de mi turno abierto: ventas por método y efectivo esperado
// (con y sin sumar la base), para que el cajero cuente contra algo.
// =====================================
router.get("/turnos/actual/cuadre", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) {
      return res.status(404).json({ error: "No tienes un turno abierto" });
    }

    const resumen = await obtenerResumenDeTurno(turno.id, req.headers.authorization);
    const gastos = await resumenGastos(turno.id);
    const movimientos = await resumenMovimientosEfectivo(turno.id);
    const porEntregar = await obtenerPorEntregar(req.headers.authorization);

    res.json({
      turno: darFormato(turno),
      resumen,
      comprobantes: await resumenComprobantes(turno.id),
      gastos,
      movimientos_efectivo: movimientos,
      por_entregar: porEntregar,
      borrador: await turnosModel.getBorrador(turno.id),
      esperado_con_base: efectivoEsperado(turno, resumen, true, gastos, movimientos),
      esperado_sin_base: efectivoEsperado(turno, resumen, false, gastos, movimientos),
    });
  } catch (error) {
    responderError(res, error, "Error al calcular el cuadre del turno");
  }
});

// =====================================
// Qué debería haber en la caja al abrir (lo que dejó el último cierre)
// =====================================
router.get("/turnos/apertura", async (req, res) => {
  try {
    res.json(await infoApertura());
  } catch (error) {
    responderError(res, error, "Error al consultar el fondo de la caja");
  }
});

// =====================================
// Pedidos abiertos ahora (los que impiden cerrar el turno)
// =====================================
router.get("/turnos/pedidos-abiertos", async (req, res) => {
  try {
    const pedidos = await obtenerPedidosAbiertos(req.headers.authorization);
    res.json({ total: pedidos.length, pedidos });
  } catch (error) {
    responderError(res, error, "Error al consultar los pedidos abiertos");
  }
});

// =====================================
// Comprobantes de transferencia de mi turno abierto
// =====================================
router.get("/turnos/actual/comprobantes", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });
    res.json(await resumenComprobantes(turno.id));
  } catch (error) {
    responderError(res, error, "Error al consultar los comprobantes");
  }
});

router.post("/turnos/actual/comprobantes", async (req, res) => {
  try {
    const valor = aPesos(req.body?.valor);
    if (!(valor > 0 && valor <= MAX_PESOS)) {
      return res.status(400).json({
        error: "El valor debe ser un entero en pesos (sin decimales) mayor que cero",
      });
    }

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    const actuales = await turnosModel.getComprobantes(turno.id);
    if (actuales.length >= MAX_COMPROBANTES) {
      return res.status(409).json({
        error: `Un turno no puede tener más de ${MAX_COMPROBANTES} comprobantes`,
      });
    }

    await turnosModel.agregarComprobante(turno.id, valor);
    res.status(201).json(await resumenComprobantes(turno.id));
  } catch (error) {
    responderError(res, error, "Error al agregar el comprobante");
  }
});

router.delete("/turnos/actual/comprobantes/:id", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de comprobante inválido" });

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    const previoComprobante = (await turnosModel.getComprobantes(turno.id)).find((c) => Number(c.id) === id);
    if (!(await turnosModel.borrarComprobante(turno.id, id))) {
      return res.status(404).json({ error: "Comprobante no encontrado" });
    }
    auditar(req, {
      accion: "COMPROBANTE_ELIMINADO",
      entidad: "turno",
      entidad_id: turno.id,
      detalle: `Se quitó un comprobante por ${previoComprobante?.valor ?? "?"}`,
    });
    res.json(await resumenComprobantes(turno.id));
  } catch (error) {
    responderError(res, error, "Error al borrar el comprobante");
  }
});

// =====================================
// Gastos de mi turno abierto: imprevistos que salen de la caja (casi siempre en efectivo)
// o se pagan con tarjeta / transferencia. Se pueden apuntar en cualquier momento del turno.
// =====================================
router.get("/turnos/actual/gastos", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });
    res.json(await resumenGastos(turno.id));
  } catch (error) {
    responderError(res, error, "Error al consultar los gastos");
  }
});

router.post("/turnos/actual/gastos", async (req, res) => {
  try {
    const { motivo, valor, metodo_pago, categoria_id } = req.body || {};

    const texto = typeof motivo === "string" ? motivo.trim() : "";
    if (texto.length < MIN_MOTIVO_GASTO || texto.length > MAX_NOTAS) {
      return res.status(400).json({
        error: `Escribe el motivo del gasto (entre ${MIN_MOTIVO_GASTO} y ${MAX_NOTAS} caracteres)`,
      });
    }

    const pesos = aPesos(valor);
    if (!(pesos > 0 && pesos <= MAX_PESOS)) {
      return res.status(400).json({
        error: "El valor del gasto debe ser un entero en pesos (sin decimales) mayor que cero",
      });
    }

    const metodo = metodo_pago ?? "EFECTIVO";
    if (!METODOS_GASTO.includes(metodo)) {
      return res.status(400).json({
        error: `El método del gasto debe ser uno de: ${METODOS_GASTO.join(", ")}`,
      });
    }

    // La categoría es opcional; si viene debe existir y estar activa
    let categoria = null;
    if (categoria_id !== undefined && categoria_id !== null && categoria_id !== "") {
      const idCategoria = validarId(categoria_id);
      const fila = idCategoria ? await turnosModel.getCategoria(idCategoria) : null;
      if (!fila) return res.status(400).json({ error: "La categoría del gasto no existe" });
      if (!fila.activa) return res.status(400).json({ error: "Esa categoría está desactivada" });
      categoria = Number(fila.id);
    }

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    const actuales = await turnosModel.getGastos(turno.id);
    if (actuales.length >= MAX_GASTOS) {
      return res.status(409).json({
        error: `Un turno no puede tener más de ${MAX_GASTOS} gastos`,
      });
    }

    await turnosModel.agregarGasto(turno.id, {
      motivo: texto,
      valor: pesos,
      metodo_pago: metodo,
      categoria_id: categoria,
      registrado_por: nombreDe(req.usuario),
    });
    auditar(req, {
      accion: "GASTO_REGISTRADO",
      entidad: "turno",
      entidad_id: turno.id,
      detalle: `${pesos} por ${metodo}. Motivo: ${texto}`,
    });
    res.status(201).json(await resumenGastos(turno.id));
  } catch (error) {
    responderError(res, error, "Error al registrar el gasto");
  }
});

router.delete("/turnos/actual/gastos/:id", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de gasto inválido" });

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    const previoGasto = (await turnosModel.getGastos(turno.id)).find((g) => Number(g.id) === id);
    if (!(await turnosModel.borrarGasto(turno.id, id))) {
      return res.status(404).json({ error: "Gasto no encontrado" });
    }
    auditar(req, {
      accion: "GASTO_ELIMINADO",
      entidad: "turno",
      entidad_id: turno.id,
      detalle: previoGasto
        ? `Se quitó un gasto de ${previoGasto.valor} (${previoGasto.motivo})`
        : "Se quitó un gasto",
    });
    res.json(await resumenGastos(turno.id));
  } catch (error) {
    responderError(res, error, "Error al borrar el gasto");
  }
});

// =====================================
// Retiros e ingresos de efectivo de mi turno abierto: plata que sale de la caja (ej. el jefe
// saca dinero) o que entra a ella (ej. un aporte para dar cambio). Siempre con motivo. No son
// gastos ni ventas: solo mueven el efectivo esperado del cuadre.
// =====================================
const TIPOS_EFECTIVO = ["RETIRO", "INGRESO"];
const MAX_MOVIMIENTOS_EFECTIVO = 200;

router.get("/turnos/actual/efectivo", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });
    res.json(await resumenMovimientosEfectivo(turno.id));
  } catch (error) {
    responderError(res, error, "Error al consultar los movimientos de efectivo");
  }
});

router.post("/turnos/actual/efectivo", async (req, res) => {
  try {
    const { tipo, motivo, valor } = req.body || {};

    if (!TIPOS_EFECTIVO.includes(tipo)) {
      return res.status(400).json({ error: `El tipo debe ser uno de: ${TIPOS_EFECTIVO.join(", ")}` });
    }
    const texto = typeof motivo === "string" ? motivo.trim() : "";
    if (texto.length < MIN_MOTIVO_GASTO || texto.length > MAX_NOTAS) {
      return res.status(400).json({
        error: `Escribe el motivo (entre ${MIN_MOTIVO_GASTO} y ${MAX_NOTAS} caracteres)`,
      });
    }
    const pesos = aPesos(valor);
    if (!(pesos > 0 && pesos <= MAX_PESOS)) {
      return res.status(400).json({
        error: "El valor debe ser un entero en pesos (sin decimales) mayor que cero",
      });
    }

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    const actuales = await turnosModel.getMovimientosEfectivo(turno.id);
    if (actuales.length >= MAX_MOVIMIENTOS_EFECTIVO) {
      return res.status(409).json({
        error: `Un turno no puede tener más de ${MAX_MOVIMIENTOS_EFECTIVO} retiros e ingresos`,
      });
    }

    await turnosModel.agregarMovimientoEfectivo(turno.id, {
      tipo,
      motivo: texto,
      valor: pesos,
      registrado_por: nombreDe(req.usuario),
    });
    auditar(req, {
      accion: "MOVIMIENTO_EFECTIVO_REGISTRADO",
      entidad: "turno",
      entidad_id: turno.id,
      detalle: `${tipo} de ${pesos}. Motivo: ${texto}`,
    });
    res.status(201).json(await resumenMovimientosEfectivo(turno.id));
  } catch (error) {
    responderError(res, error, "Error al registrar el movimiento de efectivo");
  }
});

router.delete("/turnos/actual/efectivo/:id", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de movimiento inválido" });

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    const previoMov = (await turnosModel.getMovimientosEfectivo(turno.id)).find((m) => Number(m.id) === id);
    if (!(await turnosModel.borrarMovimientoEfectivo(turno.id, id))) {
      return res.status(404).json({ error: "Movimiento no encontrado" });
    }
    auditar(req, {
      accion: "MOVIMIENTO_EFECTIVO_ELIMINADO",
      entidad: "turno",
      entidad_id: turno.id,
      detalle: previoMov
        ? `Se quitó un ${previoMov.tipo} de ${previoMov.valor} (${previoMov.motivo})`
        : "Se quitó un movimiento de efectivo",
    });
    res.json(await resumenMovimientosEfectivo(turno.id));
  } catch (error) {
    responderError(res, error, "Error al borrar el movimiento de efectivo");
  }
});

// Lo que canceló el cajero en su turno abierto: pedidos y productos, con su motivo
router.get("/turnos/actual/cancelaciones", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });
    res.json(await obtenerCancelacionesDeTurno(turno, req.headers.authorization));
  } catch (error) {
    responderError(res, error, "Error al consultar las cancelaciones del turno");
  }
});

// =====================================
// Borrador del cierre de mi turno abierto: lo que el cajero lleva contado y escrito.
// Queda en el servidor, ligado al turno, así puede salir de la pantalla (o cambiar de equipo)
// y seguir donde iba. Se borra solo al cerrar el turno.
// =====================================
router.get("/turnos/actual/borrador", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });
    res.json({ borrador: await turnosModel.getBorrador(turno.id) });
  } catch (error) {
    responderError(res, error, "Error al consultar el borrador del cierre");
  }
});

router.put("/turnos/actual/borrador", async (req, res) => {
  try {
    const datos = req.body?.datos;
    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      return res.status(400).json({ error: "El borrador debe ser un objeto" });
    }
    if (JSON.stringify(datos).length > MAX_BORRADOR) {
      return res.status(413).json({ error: "El borrador es demasiado grande" });
    }

    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });

    if (!(await turnosModel.guardarBorrador(turno.id, datos))) {
      return res.status(409).json({ error: "El turno ya está cerrado" });
    }
    res.json({ borrador: await turnosModel.getBorrador(turno.id) });
  } catch (error) {
    responderError(res, error, "Error al guardar el borrador del cierre");
  }
});

router.delete("/turnos/actual/borrador", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) return res.status(404).json({ error: "No tienes un turno abierto" });
    await turnosModel.borrarBorrador(turno.id);
    res.json({ borrador: null });
  } catch (error) {
    responderError(res, error, "Error al descartar el borrador del cierre");
  }
});

// =====================================
// Mis turnos: los últimos 15, o los de un rango (?desde&hasta, máximo 31 días seguidos).
// Siempre y solo los del usuario de la sesión: el id sale del token, no de la petición.
// =====================================
const MAX_DIAS_MIS_TURNOS = 31;

router.get("/turnos/mios", async (req, res) => {
  try {
    const { desde, hasta } = req.query;
    if (desde === undefined && hasta === undefined) {
      const filas = await turnosModel.getTurnosDeUsuario(req.usuario.sub);
      return res.json(filas.map(darFormato));
    }

    const inicio = desde !== undefined ? desde : hasta;
    const fin = hasta !== undefined ? hasta : desde;
    if (!fechaValida(inicio) || !fechaValida(fin)) {
      return res.status(400).json({ error: "Las fechas deben tener el formato AAAA-MM-DD" });
    }
    if (inicio > fin) {
      return res.status(400).json({ error: "La fecha inicial no puede ser posterior a la final" });
    }
    const dias = (new Date(`${fin}T00:00:00Z`) - new Date(`${inicio}T00:00:00Z`)) / 86400000 + 1;
    if (dias > MAX_DIAS_MIS_TURNOS) {
      return res.status(400).json({ error: `El rango no puede pasar de ${MAX_DIAS_MIS_TURNOS} días` });
    }

    const filas = await turnosModel.getTurnosDeUsuario(req.usuario.sub, { limite: 200, desde: inicio, hasta: fin });
    res.json(filas.map(darFormato));
  } catch (error) {
    responderError(res, error, "Error al consultar tus turnos");
  }
});

// =====================================
// Abrir turno. Se puede dar la base escrita, contada por denominaciones, o ambas
// (si vienen las dos tienen que coincidir).
// =====================================
router.post("/turnos/abrir", async (req, res) => {
  try {
    // Primero lo más básico: si ya tiene un turno abierto no se le pide base ni nota
    // (el índice único de la base lo garantiza también si dos peticiones llegan a la vez)
    if (await turnosModel.getTurnoAbierto(req.usuario.sub)) {
      return res.status(409).json({ error: "Ya tienes un turno abierto" });
    }

    const { base_efectivo, conteo, nota } = req.body || {};

    let base = null;
    let conteoValidado = null;

    if (conteo !== undefined && conteo !== null) {
      const resultado = validarConteo(conteo);
      if (resultado.error) {
        return res.status(400).json({ error: resultado.error });
      }
      conteoValidado = resultado.conteo;
      base = resultado.total;
    }

    if (base_efectivo !== undefined && base_efectivo !== null && base_efectivo !== "") {
      const escrita = aPesos(base_efectivo);
      if (!(escrita >= 0 && escrita <= MAX_PESOS)) {
        return res.status(400).json({
          error: "La base debe ser un valor entero en pesos (sin decimales)",
        });
      }
      if (base !== null && base !== escrita) {
        return res.status(400).json({
          error: "La base no coincide con el conteo de billetes y monedas",
        });
      }
      base = escrita;
    }

    if (base === null) {
      return res.status(400).json({
        error: "Indica la base de efectivo con que abres la caja (puede ser 0)",
      });
    }

    const textoNota = validarTexto(nota, "La nota");
    if (textoNota.error) {
      return res.status(400).json({ error: textoNota.error });
    }

    // Se compara con lo que dejó el último cierre. Si no coincide se puede abrir igual
    // (pudo ser un error de quien cerró o de quien cuenta), pero hay que dejar una nota.
    const { esperada } = await infoApertura();
    const diferenciaApertura = esperada === null ? null : base - esperada;

    if (diferenciaApertura !== null && diferenciaApertura !== 0 && !textoNota.texto) {
      return res.status(400).json({
        error:
          "La base no coincide con lo que quedó en la caja. Escribe una nota explicando la diferencia",
        codigo: "NOTA_REQUERIDA",
        base_esperada: esperada,
      });
    }

    const turno = await turnosModel.abrirTurno({
      usuario_id: req.usuario.sub,
      usuario_nombre: nombreDe(req.usuario),
      base,
      conteo: conteoValidado,
      base_esperada: esperada,
      diferencia_apertura: diferenciaApertura,
      nota_apertura: textoNota.texto,
    });

    auditar(req, {
      accion: "TURNO_ABIERTO",
      entidad: "turno",
      entidad_id: turno.id,
      detalle:
        `Base declarada: ${base}` +
        (diferenciaApertura ? `. Diferencia con la esperada: ${diferenciaApertura}` : "") +
        (textoNota.texto ? `. Nota: ${textoNota.texto}` : ""),
    });

    res.status(201).json({ mensaje: "Turno abierto", turno: darFormato(turno) });
  } catch (error) {
    if (error instanceof turnosModel.TurnoAbiertoError) {
      return res.status(409).json({ error: "Ya tienes un turno abierto" });
    }
    responderError(res, error, "Error al abrir el turno");
  }
});

// =====================================
// Cerrar un turno: cuenta del efectivo, cuadre contra las ventas y foto final.
// =====================================
async function cerrarElTurno(req, res, turno) {
  const { conteo, incluye_base, notas, deja_en_caja, comprobantes_nota } = req.body || {};

  const resultado = validarConteo(conteo);
  if (resultado.error) {
    return res.status(400).json({ error: resultado.error });
  }

  if (incluye_base !== undefined && typeof incluye_base !== "boolean") {
    return res.status(400).json({ error: "incluye_base debe ser verdadero o falso" });
  }
  const incluyeBase = incluye_base !== false;

  const textoNotas = validarTexto(notas, "Las notas");
  if (textoNotas.error) {
    return res.status(400).json({ error: textoNotas.error });
  }

  const textoComprobantes = validarTexto(comprobantes_nota, "La nota de los comprobantes");
  if (textoComprobantes.error) {
    return res.status(400).json({ error: textoComprobantes.error });
  }

  const datafono = validarDatafono(req.body || {});
  if (datafono.error) {
    return res.status(400).json({ error: datafono.error });
  }

  // Cuánto efectivo se deja en la caja (el resto se retira): es la base del día siguiente
  const deja = aPesos(deja_en_caja);
  if (!(deja >= 0 && deja <= MAX_PESOS)) {
    return res.status(400).json({
      error: "Indica cuánto dinero dejas en la caja (un valor entero en pesos, puede ser 0)",
    });
  }
  if (deja > resultado.total) {
    return res.status(400).json({
      error: "No puedes dejar en la caja más dinero del que contaste",
    });
  }

  // Con pedidos abiertos no se cierra: ese dinero y ese producto todavía están en juego
  const abiertos = await obtenerPedidosAbiertos(req.headers.authorization);
  if (abiertos.length > 0) {
    return res.status(409).json({
      error:
        `No puedes cerrar el turno: hay ${abiertos.length} pedido(s) abierto(s) (${nombrarPedidos(abiertos)}). ` +
        "Entrégalos, cóbralos o cancélalos con su motivo",
      codigo: "PEDIDOS_ABIERTOS",
      pedidos: abiertos,
    });
  }

  const resumen = await obtenerResumenDeTurno(turno.id, req.headers.authorization);

  const gastos = await resumenGastos(turno.id);
  const movimientos = await resumenMovimientosEfectivo(turno.id);
  const porEntregar = await obtenerPorEntregar(req.headers.authorization);

  const esperado = efectivoEsperado(turno, resumen, incluyeBase, gastos, movimientos);
  const contado = resultado.total;
  const comprobantes = await resumenComprobantes(turno.id);

  // Hubo transferencias (netas de lo devuelto) y no se anotó ningún comprobante: no se bloquea el cierre,
  // pero quien cierra tiene que dejar escrito por qué (se le olvidó, no llegaron...) para quien revisa.
  const transferenciasNetas =
    Number(resumen.por_metodo?.TRANSFERENCIA?.total || 0) - devuelto(resumen, "TRANSFERENCIA");
  const sinComprobantes = transferenciasNetas > 0 && comprobantes.cantidad === 0;
  if (sinComprobantes && (!textoComprobantes.texto || textoComprobantes.texto.length < MIN_NOTA_COMPROBANTES)) {
    return res.status(400).json({
      error:
        "Hubo transferencias y no anotaste ningún comprobante: escribe por qué " +
        `(mínimo ${MIN_NOTA_COMPROBANTES} caracteres) o anota los comprobantes`,
      codigo: "NOTA_COMPROBANTES_REQUERIDA",
    });
  }

  const cerrado = await turnosModel.cerrarTurno(turno.id, {
    cerrado_por: nombreDe(req.usuario),
    facturas: Number(resumen.facturas),
    total_ventas: Number(resumen.total),
    total_propinas: Number(resumen.propinas),
    ventas_efectivo: Number(resumen.por_metodo?.EFECTIVO?.total || 0),
    ventas_tarjeta: Number(resumen.por_metodo?.TARJETA?.total || 0),
    ventas_transferencia: Number(resumen.por_metodo?.TRANSFERENCIA?.total || 0),
    incluye_base: incluyeBase,
    efectivo_esperado: esperado,
    efectivo_contado: contado,
    diferencia: contado - esperado,
    efectivo_deja: deja,
    efectivo_retirado: contado - deja,
    comprobantes_total: comprobantes.total,
    comprobantes_cantidad: comprobantes.cantidad,
    comprobantes_nota: sinComprobantes ? textoComprobantes.texto : null,
    datafono_total: datafono.total,
    devoluciones_efectivo: devuelto(resumen, "EFECTIVO"),
    devoluciones_tarjeta: devuelto(resumen, "TARJETA"),
    devoluciones_transferencia: devuelto(resumen, "TRANSFERENCIA"),
    solicitudes_pendientes: Number(resumen.solicitudes_pendientes || 0),
    gastos_efectivo: gastos.por_metodo.EFECTIVO.total,
    gastos_tarjeta: gastos.por_metodo.TARJETA.total,
    gastos_transferencia: gastos.por_metodo.TRANSFERENCIA.total,
    gastos_cantidad: gastos.cantidad,
    retiros_efectivo: movimientos.retiros.total,
    ingresos_efectivo: movimientos.ingresos.total,
    movimientos_efectivo_cantidad: movimientos.cantidad,
    devoluciones_apartadas: porEntregar.total,
    devoluciones_apartadas_cantidad: porEntregar.cantidad,
    conteo_cierre: resultado.conteo,
    notas: textoNotas.texto,
  });

  if (!cerrado) {
    return res.status(409).json({ error: "El turno ya está cerrado" });
  }

  const final = await turnosModel.getTurnoById(turno.id);
  const deOtro = Number(turno.usuario_id) !== Number(req.usuario.sub);
  auditar(req, {
    accion: "TURNO_CERRADO",
    entidad: "turno",
    entidad_id: turno.id,
    detalle:
      (deOtro ? `Lo cerró el administrador (turno de ${turno.usuario_nombre}). ` : "") +
      `Esperado ${final?.efectivo_esperado ?? "?"}, contado ${final?.efectivo_contado ?? "?"}, diferencia ${final?.diferencia ?? "?"}`,
  });
  res.json({ mensaje: "Turno cerrado", turno: darFormato(final) });
}

router.post("/turnos/cerrar", async (req, res) => {
  try {
    const turno = await turnosModel.getTurnoAbierto(req.usuario.sub);
    if (!turno) {
      return res.status(404).json({ error: "No tienes un turno abierto" });
    }
    await cerrarElTurno(req, res, turno);
  } catch (error) {
    responderError(res, error, "Error al cerrar el turno");
  }
});

// =====================================
// Historial de turnos (solo ADMIN)
// GET /turnos?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&estado=ABIERTO|CERRADO
// Sin fechas: los últimos 30 días.
// =====================================
function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

router.get("/turnos", requireRol("ADMIN"), async (req, res) => {
  try {
    const hasta = req.query.hasta !== undefined ? req.query.hasta : await turnosModel.getFechaHoy();
    const desde = req.query.desde !== undefined ? req.query.desde : await turnosModel.getFechaHoy(30);
    const { estado } = req.query;

    // ?usuario_id=N: solo los turnos de ese cajero
    let usuarioId;
    if (req.query.usuario_id !== undefined) {
      usuarioId = Number(req.query.usuario_id);
      if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
        return res.status(400).json({ error: "El cajero indicado no es válido" });
      }
    }

    if (!fechaValida(desde) || !fechaValida(hasta)) {
      return res.status(400).json({ error: "Las fechas deben tener el formato AAAA-MM-DD" });
    }
    if (desde > hasta) {
      return res.status(400).json({
        error: "La fecha inicial no puede ser posterior a la final",
      });
    }
    if (estado !== undefined && !["ABIERTO", "CERRADO"].includes(estado)) {
      return res.status(400).json({ error: "El estado debe ser ABIERTO o CERRADO" });
    }

    const filas = await turnosModel.listarTurnos({ desde, hasta, estado, usuarioId });
    res.json(filas.map(darFormato));
  } catch (error) {
    responderError(res, error, "Error al consultar los turnos");
  }
});

// Comprobantes de un turno: el ADMIN ve cualquiera; un cajero, solo los suyos
router.get("/turnos/:id/comprobantes", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de turno inválido" });

    const turno = await turnosModel.getTurnoById(id);
    if (!turno) return res.status(404).json({ error: "Turno no encontrado" });

    if (req.usuario.rol !== "ADMIN" && String(turno.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({ error: "No tienes permiso para ver este turno" });
    }

    res.json(await resumenComprobantes(turno.id));
  } catch (error) {
    responderError(res, error, "Error al consultar los comprobantes");
  }
});

// Gastos de un turno: el ADMIN ve cualquiera; un cajero, solo los suyos
router.get("/turnos/:id/gastos", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de turno inválido" });

    const turno = await turnosModel.getTurnoById(id);
    if (!turno) return res.status(404).json({ error: "Turno no encontrado" });

    if (req.usuario.rol !== "ADMIN" && String(turno.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({ error: "No tienes permiso para ver este turno" });
    }

    res.json(await resumenGastos(turno.id));
  } catch (error) {
    responderError(res, error, "Error al consultar los gastos");
  }
});

// Retiros e ingresos de efectivo de un turno: el ADMIN ve cualquiera; un cajero, solo los suyos
router.get("/turnos/:id/efectivo", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de turno inválido" });

    const turno = await turnosModel.getTurnoById(id);
    if (!turno) return res.status(404).json({ error: "Turno no encontrado" });

    if (req.usuario.rol !== "ADMIN" && String(turno.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({ error: "No tienes permiso para ver este turno" });
    }

    res.json(await resumenMovimientosEfectivo(turno.id));
  } catch (error) {
    responderError(res, error, "Error al consultar los movimientos de efectivo");
  }
});

// Cancelaciones de un turno (pedidos y productos con su motivo): ADMIN cualquiera; cajero, solo los suyos
router.get("/turnos/:id/cancelaciones", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de turno inválido" });

    const turno = await turnosModel.getTurnoById(id);
    if (!turno) return res.status(404).json({ error: "Turno no encontrado" });

    if (req.usuario.rol !== "ADMIN" && String(turno.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({ error: "No tienes permiso para ver este turno" });
    }

    res.json(await obtenerCancelacionesDeTurno(turno, req.headers.authorization));
  } catch (error) {
    responderError(res, error, "Error al consultar las cancelaciones del turno");
  }
});

// Un turno: el ADMIN ve cualquiera; un cajero, solo los suyos
router.get("/turnos/:id", async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de turno inválido" });

    const turno = await turnosModel.getTurnoById(id);
    if (!turno) return res.status(404).json({ error: "Turno no encontrado" });

    if (req.usuario.rol !== "ADMIN" && String(turno.usuario_id) !== String(req.usuario.sub)) {
      return res.status(403).json({ error: "No tienes permiso para ver este turno" });
    }

    res.json(darFormato(turno));
  } catch (error) {
    responderError(res, error, "Error al consultar el turno");
  }
});

// El ADMIN puede cerrar el turno de otro (por ejemplo, si el cajero se fue sin cerrarlo)
router.post("/turnos/:id/cerrar", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) return res.status(400).json({ error: "Id de turno inválido" });

    const turno = await turnosModel.getTurnoById(id);
    if (!turno) return res.status(404).json({ error: "Turno no encontrado" });
    if (turno.estado !== "ABIERTO") {
      return res.status(409).json({ error: "El turno ya está cerrado" });
    }

    await cerrarElTurno(req, res, turno);
  } catch (error) {
    responderError(res, error, "Error al cerrar el turno");
  }
});

module.exports = router;
