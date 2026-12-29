const express = require("express");
const router = express.Router();

const facturacionModel = require("../models/facturacionModel");
const solicitudesModel = require("../models/solicitudesModel");
const cambiosModel = require("../models/cambiosModel");
const { requireRol } = require("../middlewares/auth");
const { auditar } = require("../utils/auditoria");
const {
  METODOS_VALIDOS,
  MAX_PESOS,
  ErrorDeServicio,
  aPesos,
  obtenerOrden,
  obtenerTurno,
  obtenerTurnoAbierto,
  anularOrdenEnOrdenes,
} = require("../utils/servicios");

// =========================================
// Anulaciones, cambios de método de pago y devoluciones parciales.
//
//   1. Un usuario con turno abierto crea una solicitud sobre una factura (con su motivo).
//   2. El ADMIN la aprueba o la rechaza.
//   3. Si se aprobó con dinero a devolver, quien la pidió confirma "ya devolví el dinero":
//      esa devolución se descuenta del cuadre del turno en que se confirma.
// Una factura nunca se borra y las ventas de un turno cerrado nunca cambian.
// =========================================

const TIPOS = ["ANULACION", "CAMBIO_METODO", "DEVOLUCION_PARCIAL"];
const ESTADOS = ["PENDIENTE", "APROBADA", "RECHAZADA"];
const MAX_MOTIVO = 255;
const MIN_MOTIVO = 5;
const MAX_PAGOS = 10;
const MAX_LINEAS = 50;

const nombreDe = (usuario) => usuario.nombre || usuario.correo || "Usuario";
const esAdmin = (req) => req.usuario.rol === "ADMIN";
const idValido = (valor) => {
  const id = aPesos(valor);
  return id > 0 ? id : null;
};

// Lo que se envía al cliente: números reales, JSON ya leído y dos datos derivados
function darFormato(fila) {
  if (!fila) return null;

  const numero = (v) => (v === null || v === undefined ? null : Number(v));
  const detalle =
    fila.detalle === null || fila.detalle === undefined
      ? null
      : typeof fila.detalle === "string"
        ? JSON.parse(fila.detalle)
        : fila.detalle;
  const valorDevolver = Number(fila.valor_devolver);
  const devuelto = Boolean(fila.devuelto);
  const requiereDevolucion = fila.estado === "APROBADA" && valorDevolver > 0;

  return {
    id: Number(fila.id),
    factura_id: Number(fila.factura_id),
    factura_codigo: fila.factura_codigo,
    factura_total: numero(fila.factura_total),
    factura_estado: fila.factura_estado,
    orden_id: numero(fila.orden_id),
    factura_turno_id: numero(fila.factura_turno_id),
    tipo: fila.tipo,
    motivo: fila.motivo,
    detalle,
    estado: fila.estado,
    valor_maximo: Number(fila.valor_maximo),
    valor_devolver: valorDevolver,
    aplicada: Boolean(fila.aplicada),
    turno_id: numero(fila.turno_id),
    solicitado_por_id: Number(fila.solicitado_por_id),
    solicitado_por_nombre: fila.solicitado_por_nombre,
    creada_en: fila.creada_en,
    resuelta_por_nombre: fila.resuelta_por_nombre,
    resuelta_en: fila.resuelta_en,
    nota_admin: fila.nota_admin,
    devuelto,
    requiere_devolucion: requiereDevolucion,
    por_devolver: requiereDevolucion && !devuelto,
    metodo_devolucion: fila.metodo_devolucion,
    devuelto_en: fila.devuelto_en,
    devuelto_por_nombre: fila.devuelto_por_nombre,
    devuelto_turno_id: numero(fila.devuelto_turno_id),
  };
}

function responderError(res, error, mensaje) {
  if (error instanceof ErrorDeServicio || error instanceof solicitudesModel.ErrorDeSolicitud) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: mensaje });
}

// Texto obligatorio (motivo de una solicitud o de un rechazo). Devuelve el texto limpio.
function validarMotivo(valor, nombre) {
  const texto = typeof valor === "string" ? valor.trim() : "";
  if (texto.length < MIN_MOTIVO || texto.length > MAX_MOTIVO) {
    throw new ErrorDeServicio(
      400,
      `${nombre} es obligatorio: escribe entre ${MIN_MOTIVO} y ${MAX_MOTIVO} caracteres`,
    );
  }
  return texto;
}

// Texto opcional (nota del admin al aprobar)
function validarNota(valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== "string" || valor.trim().length > MAX_MOTIVO) {
    throw new ErrorDeServicio(400, `La nota debe ser un texto de máximo ${MAX_MOTIVO} caracteres`);
  }
  return valor.trim() || null;
}

// Pagos nuevos de un cambio de método: válidos y que sumen el total de la factura
function validarPagosNuevos(pagos, factura) {
  if (!Array.isArray(pagos) || pagos.length === 0 || pagos.length > MAX_PAGOS) {
    throw new ErrorDeServicio(
      400,
      `Indica cómo se pagó realmente la venta (entre 1 y ${MAX_PAGOS} pagos)`,
    );
  }

  const validados = [];
  let suma = 0;
  for (const pago of pagos) {
    if (!pago || !METODOS_VALIDOS.includes(pago.metodo_pago)) {
      throw new ErrorDeServicio(400, `Método de pago inválido: ${pago?.metodo_pago}`);
    }
    const valor = aPesos(pago.valor);
    if (!(valor > 0 && valor <= MAX_PESOS)) {
      throw new ErrorDeServicio(
        400,
        "Todos los pagos deben ser valores enteros en pesos (sin decimales) mayores que cero",
      );
    }
    validados.push({ metodo_pago: pago.metodo_pago, valor });
    suma += valor;
  }

  const total = Number(factura.total);
  if (suma !== total) {
    throw new ErrorDeServicio(
      400,
      `Los pagos suman $${suma.toLocaleString("es-CO")} y la factura es de $${total.toLocaleString("es-CO")}`,
    );
  }

  // Tiene que ser realmente distinto a lo que ya está registrado
  const clave = (lista) =>
    lista
      .map((p) => `${p.metodo_pago}:${Number(p.valor)}`)
      .sort()
      .join("|");
  if (clave(validados) === clave(factura.pagos || [])) {
    throw new ErrorDeServicio(400, "Los pagos indicados son iguales a los que ya tiene la venta");
  }

  return validados;
}

// Productos que se devuelven: cada línea de la orden, con la cantidad (sin pasarse de lo
// pedido ni de lo que ya se devolvió antes). Devuelve las líneas y el valor total.
async function validarDevolucionParcial(items, factura, authorization) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINEAS) {
    throw new ErrorDeServicio(400, "Indica qué productos se devuelven y en qué cantidad");
  }

  const orden = await obtenerOrden(factura.orden_id, authorization);
  const lineas = new Map((orden.detalle || []).map((l) => [Number(l.id), l]));

  // Cantidades ya devueltas en solicitudes aprobadas antes
  const previas = await solicitudesModel.getParcialesAprobadas(factura.id);
  const yaDevuelto = new Map();
  let valorPrevio = 0;
  for (const previa of previas) {
    valorPrevio += previa.valor;
    for (const it of previa.detalle?.items || []) {
      yaDevuelto.set(it.detalle_id, (yaDevuelto.get(it.detalle_id) || 0) + it.cantidad);
    }
  }

  const vistos = new Set();
  const validados = [];
  let valor = 0;

  for (const item of items) {
    const detalleId = aPesos(item?.detalle_id);
    const cantidad = aPesos(item?.cantidad);

    if (!(detalleId > 0) || !(cantidad > 0)) {
      throw new ErrorDeServicio(400, "Cada producto necesita su id y una cantidad entera mayor que cero");
    }
    if (vistos.has(detalleId)) {
      throw new ErrorDeServicio(400, "Un producto no puede venir repetido");
    }
    vistos.add(detalleId);

    const linea = lineas.get(detalleId);
    if (!linea) {
      throw new ErrorDeServicio(400, `El producto ${detalleId} no pertenece a esta venta`);
    }

    const disponible = Number(linea.cantidad) - (yaDevuelto.get(detalleId) || 0);
    if (cantidad > disponible) {
      throw new ErrorDeServicio(
        409,
        `De "${linea.nombre_producto}" solo se pueden devolver ${Math.max(disponible, 0)} unidad(es)`,
      );
    }

    const precio = aPesos(Number(linea.precio_unitario));
    if (!(precio >= 0)) {
      throw new ErrorDeServicio(502, "El precio de un producto de la orden no es un valor entero en pesos");
    }

    validados.push({
      detalle_id: detalleId,
      producto_id: linea.producto_id === undefined ? null : Number(linea.producto_id),
      nombre: linea.nombre_producto,
      cantidad,
      precio_unitario: precio,
      valor: precio * cantidad,
    });
    valor += precio * cantidad;
  }

  if (valor <= 0) {
    throw new ErrorDeServicio(400, "El valor de la devolución debe ser mayor que cero");
  }
  // Lo que costaron los productos incluye los cambios de producto (excedente cobrado o diferencia devuelta)
  const netoCambios = await cambiosModel.getNeto(factura.id);
  if (valorPrevio + valor > Number(factura.subtotal) + netoCambios) {
    throw new ErrorDeServicio(409, "Con esto se devolvería más de lo que costaron los productos de la venta");
  }

  return { items: validados, valor };
}

// Lo que todavía se podría devolver de una factura completa: el total, más lo que los cambios de
// producto sumaron o devolvieron, menos lo ya devuelto en parciales
async function maximoAnulable(factura) {
  const previas = await solicitudesModel.getParcialesAprobadas(factura.id);
  const netoCambios = await cambiosModel.getNeto(factura.id);
  return Number(factura.total) + netoCambios - previas.reduce((suma, p) => suma + p.valor, 0);
}

// Un cajero solo ve y pide cosas de lo que cobró él; el ADMIN, de cualquiera
function puedeVerFactura(req, factura) {
  return esAdmin(req) || String(factura.usuario_id) === String(req.usuario.sub);
}

// =========================================
// Crear una solicitud
// POST /solicitudes
//   { factura_id, tipo, motivo, pagos?: [{metodo_pago, valor}], items?: [{detalle_id, cantidad}] }
// =========================================
router.post("/solicitudes", async (req, res) => {
  try {
    const { factura_id: facturaBruta, tipo, motivo, pagos, items } = req.body || {};

    const factura_id = idValido(facturaBruta);
    if (!factura_id) throw new ErrorDeServicio(400, "factura_id es obligatorio");
    if (!TIPOS.includes(tipo)) {
      throw new ErrorDeServicio(400, `El tipo debe ser uno de: ${TIPOS.join(", ")}`);
    }
    const textoMotivo = validarMotivo(motivo, "El motivo");

    // La solicitud queda dentro de un turno (y aparece en su cierre)
    const turno = await obtenerTurnoAbierto(req.headers.authorization);
    if (!turno) {
      throw new ErrorDeServicio(
        409,
        "No tienes un turno abierto. Abre tu turno para poder pedir una anulación o devolución",
      );
    }

    const factura = await facturacionModel.getFacturaById(factura_id);
    if (!factura) throw new ErrorDeServicio(404, "Factura no encontrada");
    if (!puedeVerFactura(req, factura)) {
      throw new ErrorDeServicio(403, "Solo puedes pedir cambios sobre las ventas que cobraste tú");
    }
    if (factura.estado === "ANULADA") {
      throw new ErrorDeServicio(409, "Esta factura ya está anulada");
    }

    let detalle = null;
    let valor_maximo = 0;

    if (tipo === "ANULACION") {
      valor_maximo = await maximoAnulable(factura);
    } else if (tipo === "CAMBIO_METODO") {
      detalle = { pagos_nuevos: validarPagosNuevos(pagos, factura) };
    } else {
      const parcial = await validarDevolucionParcial(items, factura, req.headers.authorization);
      detalle = { items: parcial.items };
      valor_maximo = parcial.valor;
    }

    const id = await solicitudesModel.crear({
      factura_id,
      tipo,
      motivo: textoMotivo,
      detalle,
      valor_maximo,
      turno_id: Number(turno.id),
      usuario_id: req.usuario.sub,
      usuario_nombre: nombreDe(req.usuario),
    });

    auditar(req, {
      accion: "SOLICITUD_CREADA",
      entidad: "solicitud",
      entidad_id: id,
      detalle: `${tipo} de la factura ${factura_id}. Motivo: ${textoMotivo}`,
    });

    res.status(201).json({
      mensaje: "Solicitud enviada: queda pendiente de aprobación del administrador",
      solicitud: darFormato(await solicitudesModel.getById(id)),
    });
  } catch (error) {
    if (error instanceof solicitudesModel.SolicitudPendienteError) {
      return res.status(409).json({
        error: "Esta venta ya tiene una solicitud pendiente: espera a que el administrador la resuelva",
      });
    }
    responderError(res, error, "Error al crear la solicitud");
  }
});

// =========================================
// Listar solicitudes
// GET /solicitudes?estado=&turno_id=&factura_id=&por_devolver=1
// El ADMIN ve todas; un cajero, solo las que pidió él.
// =========================================
router.get("/solicitudes", async (req, res) => {
  try {
    const { estado, turno_id, factura_id, por_devolver } = req.query;
    const filtro = {};

    if (estado !== undefined) {
      if (!ESTADOS.includes(estado)) {
        throw new ErrorDeServicio(400, `El estado debe ser uno de: ${ESTADOS.join(", ")}`);
      }
      filtro.estado = estado;
    }
    if (turno_id !== undefined) {
      filtro.turnoId = idValido(turno_id);
      if (!filtro.turnoId) throw new ErrorDeServicio(400, "turno_id inválido");
    }
    if (factura_id !== undefined) {
      filtro.facturaId = idValido(factura_id);
      if (!filtro.facturaId) throw new ErrorDeServicio(400, "factura_id inválido");
    }
    if (por_devolver === "1" || por_devolver === "true") filtro.porDevolver = true;
    if (!esAdmin(req)) filtro.usuarioId = req.usuario.sub;

    const filas = await solicitudesModel.listar(filtro);
    res.json(filas.map(darFormato));
  } catch (error) {
    responderError(res, error, "Error al consultar las solicitudes");
  }
});

// =========================================
// Devoluciones por entregar: aprobadas con dinero y todavía sin entregar, de cualquier cajero.
// GET /solicitudes/por-entregar
// Lo ven todos los usuarios con sesión: ese dinero queda apartado en la caja y lo entrega quien
// tenga el turno abierto (no tiene que ser quien pidió la solicitud).
// =========================================
router.get("/solicitudes/por-entregar", async (req, res) => {
  try {
    const lista = (await solicitudesModel.listar({ porDevolver: true })).map(darFormato);
    res.json({
      cantidad: lista.length,
      total: lista.reduce((suma, s) => suma + s.valor_devolver, 0),
      lista,
    });
  } catch (error) {
    responderError(res, error, "Error al consultar las devoluciones por entregar");
  }
});

router.get("/solicitudes/:id", async (req, res) => {
  try {
    const id = idValido(req.params.id);
    if (!id) throw new ErrorDeServicio(400, "Id de solicitud inválido");

    const solicitud = await solicitudesModel.getById(id);
    if (!solicitud) throw new ErrorDeServicio(404, "Solicitud no encontrada");
    if (!esAdmin(req) && String(solicitud.solicitado_por_id) !== String(req.usuario.sub)) {
      throw new ErrorDeServicio(403, "No tienes permiso para ver esta solicitud");
    }

    res.json(darFormato(solicitud));
  } catch (error) {
    responderError(res, error, "Error al consultar la solicitud");
  }
});

// =========================================
// Aprobar (solo ADMIN)
// POST /solicitudes/:id/aprobar   { nota?, valor_devolver? }
// valor_devolver: cuánto dinero se devuelve (por defecto todo lo que se pidió; puede ser 0,
// por ejemplo si el producto ya estaba preparado). Aprobar una anulación anula también la orden.
// =========================================
router.post("/solicitudes/:id/aprobar", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = idValido(req.params.id);
    if (!id) throw new ErrorDeServicio(400, "Id de solicitud inválido");

    const { nota, valor_devolver } = req.body || {};
    const textoNota = validarNota(nota);

    let valor;
    if (valor_devolver !== undefined && valor_devolver !== null && valor_devolver !== "") {
      valor = aPesos(valor_devolver);
      if (!(valor >= 0 && valor <= MAX_PESOS)) {
        throw new ErrorDeServicio(400, "El valor a devolver debe ser un entero en pesos (sin decimales)");
      }
    }

    const solicitud = await solicitudesModel.getById(id);
    if (!solicitud) throw new ErrorDeServicio(404, "Solicitud no encontrada");
    if (solicitud.estado !== "PENDIENTE") {
      throw new ErrorDeServicio(409, "Esta solicitud ya fue resuelta");
    }

    // Un cambio de método solo cambia las cifras si la venta está en un turno que sigue abierto:
    // un turno cerrado no se toca (el cambio queda como nota aprobada)
    let aplicarPagos = false;
    if (solicitud.tipo === "CAMBIO_METODO" && solicitud.factura_turno_id) {
      const turno = await obtenerTurno(solicitud.factura_turno_id, req.headers.authorization);
      aplicarPagos = turno?.estado === "ABIERTO";
    }

    await solicitudesModel.aprobar(
      id,
      { valor_devolver: valor, nota: textoNota, admin: nombreDe(req.usuario), aplicarPagos },
      {
        antesDeConfirmar:
          solicitud.tipo === "ANULACION"
            ? ({ factura }) => anularOrdenEnOrdenes(factura.orden_id, req.headers.authorization)
            : undefined,
      },
    );

    auditar(req, {
      accion: "SOLICITUD_APROBADA",
      entidad: "solicitud",
      entidad_id: id,
      detalle:
        `${solicitud.tipo} de la factura ${solicitud.factura_id}` +
        (valor !== undefined ? `. Valor a devolver: ${valor}` : "") +
        (textoNota ? `. Nota: ${textoNota}` : ""),
    });

    res.json({
      mensaje: "Solicitud aprobada",
      solicitud: darFormato(await solicitudesModel.getById(id)),
    });
  } catch (error) {
    responderError(res, error, "Error al aprobar la solicitud");
  }
});

// =========================================
// Rechazar (solo ADMIN): no se devuelve dinero. La nota con la razón es obligatoria.
// POST /solicitudes/:id/rechazar   { nota }
// =========================================
router.post("/solicitudes/:id/rechazar", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = idValido(req.params.id);
    if (!id) throw new ErrorDeServicio(400, "Id de solicitud inválido");

    const nota = validarMotivo(req.body?.nota, "La razón del rechazo");

    const solicitud = await solicitudesModel.getById(id);
    if (!solicitud) throw new ErrorDeServicio(404, "Solicitud no encontrada");

    if (!(await solicitudesModel.rechazar(id, { nota, admin: nombreDe(req.usuario) }))) {
      throw new ErrorDeServicio(409, "Esta solicitud ya fue resuelta");
    }

    auditar(req, {
      accion: "SOLICITUD_RECHAZADA",
      entidad: "solicitud",
      entidad_id: id,
      detalle: `${solicitud.tipo} de la factura ${solicitud.factura_id}. Razón: ${nota}`,
    });

    res.json({
      mensaje: "Solicitud rechazada",
      solicitud: darFormato(await solicitudesModel.getById(id)),
    });
  } catch (error) {
    responderError(res, error, "Error al rechazar la solicitud");
  }
});

// =========================================
// "Ya devolví el dinero": quien tenga un turno abierto confirma la entrega (puede ser otro
// cajero distinto del que pidió la solicitud, por ejemplo el del turno siguiente).
// POST /solicitudes/:id/devolver   { metodo_devolucion?: EFECTIVO | TARJETA | TRANSFERENCIA }
// Hay que tener un turno abierto: la devolución se descuenta del cuadre de ESE turno
// (efectivo esperado si fue en efectivo, total del datáfono si fue por tarjeta).
// =========================================
router.post("/solicitudes/:id/devolver", async (req, res) => {
  try {
    const id = idValido(req.params.id);
    if (!id) throw new ErrorDeServicio(400, "Id de solicitud inválido");

    const metodo = req.body?.metodo_devolucion ?? "EFECTIVO";
    if (!METODOS_VALIDOS.includes(metodo)) {
      throw new ErrorDeServicio(400, `Método de devolución inválido: ${metodo}`);
    }

    const solicitud = await solicitudesModel.getById(id);
    if (!solicitud) throw new ErrorDeServicio(404, "Solicitud no encontrada");
    if (solicitud.estado !== "APROBADA" || !(Number(solicitud.valor_devolver) > 0)) {
      throw new ErrorDeServicio(409, "Esta solicitud no tiene dinero por devolver");
    }
    if (solicitud.devuelto) {
      throw new ErrorDeServicio(409, "La devolución ya fue confirmada");
    }

    const turno = await obtenerTurnoAbierto(req.headers.authorization);
    if (!turno) {
      throw new ErrorDeServicio(
        409,
        "No tienes un turno abierto. Abre tu turno para registrar la devolución",
      );
    }

    const registrada = await solicitudesModel.registrarDevolucion(id, {
      metodo,
      usuario_id: req.usuario.sub,
      usuario_nombre: nombreDe(req.usuario),
      turno_id: Number(turno.id),
    });
    if (!registrada) throw new ErrorDeServicio(409, "La devolución ya fue confirmada");

    auditar(req, {
      accion: "DEVOLUCION_ENTREGADA",
      entidad: "solicitud",
      entidad_id: id,
      detalle: `Se entregaron ${solicitud.valor_devolver} por ${metodo} (factura ${solicitud.factura_id})`,
    });

    res.json({
      mensaje: "Devolución registrada: se descontó del cuadre de tu turno",
      solicitud: darFormato(await solicitudesModel.getById(id)),
    });
  } catch (error) {
    responderError(res, error, "Error al registrar la devolución");
  }
});

module.exports = router;
