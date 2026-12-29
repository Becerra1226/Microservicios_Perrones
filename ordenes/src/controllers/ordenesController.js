const express = require("express");
const router = express.Router();
const axios = require("axios");
const ordenesModel = require("../models/ordenesModel");
const { requireRol, requireServicio } = require("../middlewares/auth");
const { auditar } = require("../utils/auditoria");

// Lo de caja (listas de pedidos para cobrar y cerrar turno) no es del MESERO: este solo toma pedidos
const soloCaja = requireRol("ADMIN", "CAJERO");

// Estado de servicio de la orden y estado de cobro son independientes
const ESTADOS = ["PENDIENTE", "LISTA", "ENTREGADA", "CANCELADA"];
const ESTADOS_PAGO = ["PENDIENTE", "PAGADA"];

// Transiciones permitidas del estado de servicio:
//   PENDIENTE (en preparación) -> LISTA (se llama al cliente / se activa la ficha) -> ENTREGADA
// LISTA puede volver a PENDIENTE (por si se marcó por error).
// ENTREGADA y CANCELADA son finales; la única forma de reabrir una cuenta abierta ya
// entregada es agregarle productos (POST /ordenes/:id/productos), que la devuelve a PENDIENTE.
const TRANSICIONES = {
  PENDIENTE: ["LISTA", "ENTREGADA", "CANCELADA"],
  LISTA: ["PENDIENTE", "ENTREGADA", "CANCELADA"],
  ENTREGADA: [],
  CANCELADA: [],
};

// Autoservicio: el pedido no se entrega hasta que se paga.
// Las cuentas abiertas (paga_al_final) se sirven primero y se pagan al final.
const REQUIERE_PAGO_PARA_ENTREGAR = true;

const MIN_MOTIVO = 5;
const MAX_MOTIVO = 255;

// Todo lo que se cancela necesita un motivo escrito: el administrador lo revisa después.
// Devuelve el texto limpio o null si falta o no tiene el largo permitido.
function motivoValido(valor) {
  const texto = typeof valor === "string" ? valor.trim() : "";
  return texto.length >= MIN_MOTIVO && texto.length <= MAX_MOTIVO ? texto : null;
}

const MENSAJE_MOTIVO = `Escribe el motivo de la cancelación (entre ${MIN_MOTIVO} y ${MAX_MOTIVO} caracteres)`;

const nombreDe = (usuario) => usuario.nombre || usuario.correo || "Usuario";

// YYYY-MM-DD y que sea una fecha real (no 2026-02-31)
function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

const MAX_CANTIDAD = 100;
const MAX_LINEAS = 100;
const MAX_MESA = 255;
// Tope de mesas que se pueden configurar desde el panel de administración
const MAX_MESAS_CONFIGURABLES = 99;

// Error con un código HTTP asociado, para responder de forma clara
class ErrorDeServicio extends Error {
  constructor(status, mensaje, codigo) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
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

// ¿Hay algún turno de caja abierto? Se lo pregunta al servicio de turnos (con la clave interna,
// porque el token de un mesero no entra a las rutas de caja). Si no se puede saber, se avisa:
// mejor no tomar pedidos que tomarlos sin que nadie pueda cobrarlos.
async function hayTurnoAbierto(authorization) {
  const url = process.env.TURNOS_URL;
  const clave = process.env.INTERNAL_KEY;

  if (!url || !clave) {
    throw new ErrorDeServicio(
      503,
      "El servidor no está configurado para verificar el turno de caja",
    );
  }

  try {
    const respuesta = await axios.get(`${url}/turnos/hay-abierto`, {
      headers: { Authorization: authorization, "X-Clave-Interna": clave },
      timeout: 5000,
    });
    return respuesta.data?.abierto === true;
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    console.error("No se pudo consultar los turnos abiertos:", error.message);
    throw new ErrorDeServicio(
      503,
      "No se pudo verificar si hay un turno de caja abierto, intenta de nuevo",
    );
  }
}

// El mesero solo toma pedidos mientras alguien tiene la caja abierta (si no, nadie podría cobrarlos).
// Con el cajero y el administrador esto no cambia: ellos mismos abren su turno cuando van a cobrar.
async function exigirTurnoSiEsMesero(req) {
  if (req.usuario.rol !== "MESERO") return;

  if (!(await hayTurnoAbierto(req.headers.authorization))) {
    throw new ErrorDeServicio(
      409,
      "No hay un turno de caja abierto: la cajera debe abrir su turno antes de tomar pedidos",
      "SIN_TURNO",
    );
  }
}

// Inventario: descuenta (VENTA) o devuelve (DEVOLUCION) los insumos de unos productos según sus
// recetas. Es un extra: si el servicio de inventario no responde o no está configurado, el pedido
// sigue adelante (ya está guardado) y solo queda un aviso en el log. La referencia identifica la
// tanda o la cancelación: si se repite, inventario no descuenta dos veces.
// Devuelve lo que contestó inventario ({ avisos, sin_receta, ... }) o null.
async function moverInventario({ referencia, tipo, lineas, authorization }) {
  const url = process.env.INVENTARIO_URL;
  const clave = process.env.INTERNAL_KEY;
  const utiles = (lineas || []).filter((l) => Number(l.cantidad) >= 1);

  if (!url || !clave || utiles.length === 0) return null;

  try {
    const respuesta = await axios.post(
      `${url}/inventario/consumos`,
      {
        referencia,
        tipo,
        lineas: utiles.map((l) => ({ producto_id: Number(l.producto_id), cantidad: Number(l.cantidad) })),
      },
      { headers: { Authorization: authorization, "X-Clave-Interna": clave }, timeout: 4000 },
    );
    return respuesta.data || null;
  } catch (error) {
    console.error(
      `[INVENTARIO] No se pudo ${tipo === "VENTA" ? "descontar" : "devolver"} (${referencia}): ${
        error.response?.data?.error || error.message
      }`,
    );
    return null;
  }
}

function idValido(valor) {
  const id = aEntero(valor);
  return id > 0 ? id : null;
}

// Valida la lista de productos de una orden (o de una tanda nueva)
function validarLineas(productos) {
  if (!Array.isArray(productos) || productos.length === 0) {
    throw new ErrorDeServicio(400, "Debe enviar productos");
  }

  if (productos.length > MAX_LINEAS) {
    throw new ErrorDeServicio(
      400,
      `Una orden no puede tener más de ${MAX_LINEAS} líneas`,
    );
  }

  const lineas = [];

  for (const item of productos) {
    if (
      !item ||
      item.producto_id === undefined ||
      item.cantidad === undefined
    ) {
      throw new ErrorDeServicio(400, "producto_id y cantidad son obligatorios");
    }

    const producto_id = aEntero(item.producto_id);
    const cantidad = aEntero(item.cantidad);

    if (!(producto_id > 0)) {
      throw new ErrorDeServicio(
        400,
        "producto_id debe ser un número entero positivo",
      );
    }

    if (!(cantidad >= 1 && cantidad <= MAX_CANTIDAD)) {
      throw new ErrorDeServicio(
        400,
        `cantidad debe ser un número entero entre 1 y ${MAX_CANTIDAD}`,
      );
    }

    lineas.push({ producto_id, cantidad, sin: validarSin(item.sin) });
  }

  return lineas;
}

// Lo que el cliente NO quiere en el producto ("Sin cebolla"): una lista corta de textos cortos.
// Sin notas devuelve null. Se limpia (sin espacios de más ni repetidos) y se rechaza lo absurdo.
const MAX_NOTAS = 12;
const MAX_LARGO_NOTA = 40;

function validarSin(valor) {
  if (valor === undefined || valor === null) return null;

  if (!Array.isArray(valor) || valor.length > MAX_NOTAS) {
    throw new ErrorDeServicio(400, "Las notas del producto no son válidas");
  }

  const limpias = [];

  for (const nota of valor) {
    const texto =
      typeof nota === "string" ? nota.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";

    if (texto.length < 1 || texto.length > MAX_LARGO_NOTA) {
      throw new ErrorDeServicio(
        400,
        `Cada nota del producto debe tener entre 1 y ${MAX_LARGO_NOTA} caracteres`,
      );
    }
    if (!limpias.includes(texto)) limpias.push(texto);
  }

  return limpias.length > 0 ? limpias : null;
}

// Busca los productos en el MS Productos (una consulta por producto distinto)
// y arma las líneas con su precio y subtotal, calculados en centavos.
async function armarDetalle(lineas, authorization) {
  const ids = [...new Set(lineas.map((l) => l.producto_id))];
  const catalogo = new Map();

  await Promise.all(
    ids.map(async (id) => {
      catalogo.set(id, await obtenerProducto(id, authorization));
    }),
  );

  let subtotalCentavos = 0;
  const detalleOrden = [];

  for (const linea of lineas) {
    const producto = catalogo.get(linea.producto_id);

    // Un producto agotado (disponible = 0) no se puede pedir. Si el servicio de
    // productos aún no tiene la columna, el campo no viene y se considera disponible.
    if (producto.disponible === 0 || producto.disponible === false) {
      throw new ErrorDeServicio(
        409,
        `El producto ${producto.nombre} está agotado`,
      );
    }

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
      sin: linea.sin,
    });
  }

  return { detalleOrden, subtotalGeneral: subtotalCentavos / 100 };
}

// Da forma a una fila de mesa (con su orden abierta, si tiene)
function aMesa(fila) {
  const ocupada = fila.orden_id !== null && fila.orden_id !== undefined;

  return {
    numero: Number(fila.numero),
    nombre: fila.nombre,
    activa: Boolean(fila.activa),
    ocupada,
    orden: ocupada
      ? {
          id: Number(fila.orden_id),
          codigo: fila.codigo,
          estado: fila.estado,
          estado_pago: fila.estado_pago,
          paga_al_final: Boolean(fila.paga_al_final),
          subtotal: Number(fila.subtotal),
          total: Number(fila.total),
          fecha_creacion: fila.fecha_creacion,
          tomado_por_nombre: fila.tomado_por_nombre ?? null,
          rondas: Number(fila.rondas) || 1,
        }
      : null,
  };
}

// =========================================
// Turno de caja (para que la pantalla del mesero avise antes de intentar)
// =========================================
router.get("/turno-abierto", async (req, res) => {
  try {
    res.json({ abierto: await hayTurnoAbierto(req.headers.authorization) });
  } catch (error) {
    if (error instanceof ErrorDeServicio) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: "Error al consultar el turno de caja" });
  }
});

// =========================================
// Mesas
// =========================================
// ?todas=1 incluye las mesas desactivadas (panel de administración)
router.get("/mesas", async (req, res) => {
  try {
    const filas = await ordenesModel.getMesas({
      todas: req.query.todas === "1",
    });

    res.json(filas.map(aMesa));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las mesas",
    });
  }
});

// Cambia la cantidad de mesas (solo ADMIN): quedan activas de la 1 a la N.
// No deja quitar una mesa que tenga un pedido abierto.
router.put("/mesas/cantidad", requireRol("ADMIN"), async (req, res) => {
  try {
    const cantidad = aEntero((req.body || {}).cantidad);

    if (!(cantidad >= 1 && cantidad <= MAX_MESAS_CONFIGURABLES)) {
      return res.status(400).json({
        error: `La cantidad de mesas debe ser un número entero entre 1 y ${MAX_MESAS_CONFIGURABLES}`,
      });
    }

    await ordenesModel.fijarCantidadMesas(cantidad);
    auditar(req, { accion: "MESAS_CANTIDAD_CAMBIADA", entidad: "mesas", detalle: `Ahora hay ${cantidad} mesas` });

    const filas = await ordenesModel.getMesas({ todas: true });

    res.json(filas.map(aMesa));
  } catch (error) {
    if (error instanceof ordenesModel.MesasOcupadasError) {
      return res.status(409).json({
        error: `No se pueden quitar las mesas ${error.numeros.join(", ")}: tienen un pedido abierto`,
      });
    }

    console.error(error);

    res.status(500).json({
      error: "Error al cambiar la cantidad de mesas",
    });
  }
});

router.get("/mesas/:numero", async (req, res) => {
  try {
    const numero = idValido(req.params.numero);

    if (!numero) {
      return res.status(400).json({
        error: "Número de mesa inválido",
      });
    }

    const fila = await ordenesModel.getMesa(numero);

    if (!fila) {
      return res.status(404).json({
        error: "Mesa no encontrada",
      });
    }

    const mesa = aMesa(fila);

    // Con la orden abierta se incluye su detalle, con la tanda de cada línea
    if (mesa.orden) {
      mesa.orden.detalle = await ordenesModel.getDetalleOrden(mesa.orden.id);
    }

    res.json(mesa);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener la mesa",
    });
  }
});

// =========================================
// Órdenes
// =========================================
router.get("/ordenes", soloCaja, async (req, res) => {
  try {
    const { estado, estado_pago, mesa } = req.query;

    // estado acepta varios valores separados por coma: ?estado=PENDIENTE,LISTA
    let estados;
    if (estado !== undefined) {
      estados = String(estado).split(",");

      if (!estados.every((e) => ESTADOS.includes(e))) {
        return res.status(400).json({
          error: `Estado inválido. Valores permitidos: ${ESTADOS.join(", ")}`,
        });
      }
    }

    if (estado_pago !== undefined && !ESTADOS_PAGO.includes(estado_pago)) {
      return res.status(400).json({
        error: `Estado de pago inválido. Valores permitidos: ${ESTADOS_PAGO.join(", ")}`,
      });
    }

    let numeroMesa;
    if (mesa !== undefined) {
      numeroMesa = idValido(mesa);

      if (!numeroMesa) {
        return res.status(400).json({
          error: "Número de mesa inválido",
        });
      }
    }

    var result = await ordenesModel.getOrdenes({
      estados,
      estado_pago,
      mesa: numeroMesa,
    });

    res.json(result);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener órdenes",
    });
  }
});

// Pedidos abiertos (por preparar, entregar o cobrar): con ellos no se puede cerrar un turno
router.get("/ordenes/abiertas", soloCaja, async (req, res) => {
  try {
    res.json(await ordenesModel.getAbiertas());
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener los pedidos abiertos",
    });
  }
});

// Da forma a una fila de cancelaciones (números reales)
const formatoCancelacion = (c) => ({
  id: Number(c.id),
  orden_id: Number(c.orden_id),
  codigo: c.codigo,
  mesa: c.mesa === null ? null : Number(c.mesa),
  estado_pago: c.estado_pago,
  tipo: c.tipo,
  nombre_producto: c.nombre_producto,
  cantidad: Number(c.cantidad),
  valor: Number(c.valor),
  motivo: c.motivo,
  estado_orden: c.estado_orden,
  usuario_nombre: c.usuario_nombre,
  creada_en: c.creada_en,
});

// Cancelaciones de un cajero entre dos momentos: la ventana de su turno (las pide el MS Turnos).
// GET /cancelaciones/turno?desde=<fecha ISO>&hasta=<fecha ISO>&usuario_id=
// Un cajero solo ve las suyas; el ADMIN indica de quién con usuario_id (sin él, las suyas).
router.get("/cancelaciones/turno", soloCaja, async (req, res) => {
  try {
    const desde = new Date(req.query.desde);
    const hasta = new Date(req.query.hasta);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime())) {
      return res.status(400).json({ error: "desde y hasta deben ser fechas válidas" });
    }
    if (desde > hasta) {
      return res.status(400).json({ error: "La fecha inicial no puede ser posterior a la final" });
    }

    let usuarioId = req.usuario.sub;
    if (req.usuario.rol === "ADMIN" && req.query.usuario_id !== undefined) {
      usuarioId = idValido(req.query.usuario_id);
      if (!usuarioId) return res.status(400).json({ error: "usuario_id inválido" });
    }

    const filas = await ordenesModel.getCancelacionesDeUsuario({
      usuario_id: usuarioId,
      desde,
      hasta,
    });
    res.json(filas.map(formatoCancelacion));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las cancelaciones del turno",
    });
  }
});

// Cancelaciones con su motivo (solo ADMIN). Sin fechas: los últimos 30 días.
// GET /cancelaciones?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&tipo=ORDEN|PRODUCTO&orden_id=
router.get("/cancelaciones", requireRol("ADMIN"), async (req, res) => {
  try {
    const hasta =
      req.query.hasta !== undefined ? req.query.hasta : await ordenesModel.getFechaHoy();
    const desde =
      req.query.desde !== undefined ? req.query.desde : await ordenesModel.getFechaHoy(30);
    const { tipo, orden_id } = req.query;

    if (!fechaValida(desde) || !fechaValida(hasta)) {
      return res.status(400).json({ error: "Las fechas deben tener el formato AAAA-MM-DD" });
    }
    if (desde > hasta) {
      return res.status(400).json({
        error: "La fecha inicial no puede ser posterior a la final",
      });
    }
    if (tipo !== undefined && !["ORDEN", "PRODUCTO"].includes(tipo)) {
      return res.status(400).json({ error: "El tipo debe ser ORDEN o PRODUCTO" });
    }

    let ordenId;
    if (orden_id !== undefined) {
      ordenId = idValido(orden_id);
      if (!ordenId) return res.status(400).json({ error: "Id de orden inválido" });
    }

    const filas = await ordenesModel.getCancelaciones({
      desde,
      hasta,
      tipo,
      orden_id: ordenId,
    });

    res.json(filas.map(formatoCancelacion));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener las cancelaciones",
    });
  }
});

// Productos más vendidos entre dos fechas (solo ADMIN). Sin fechas: hoy.
// GET /reportes/productos?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
// { desde, hasta, ordenes, unidades, total, productos: [{ producto_id, nombre, cantidad, total }] }
const MAX_DIAS_REPORTE = 366;
router.get("/reportes/productos", requireRol("ADMIN"), async (req, res) => {
  try {
    const hoy = await ordenesModel.getFechaHoy();
    const desde = req.query.desde !== undefined ? req.query.desde : hoy;
    const hasta = req.query.hasta !== undefined ? req.query.hasta : desde;

    if (!fechaValida(desde) || !fechaValida(hasta)) {
      return res.status(400).json({ error: "Las fechas deben tener el formato AAAA-MM-DD" });
    }
    if (desde > hasta) {
      return res.status(400).json({ error: "La fecha inicial no puede ser posterior a la final" });
    }
    const dias = (new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000 + 1;
    if (dias > MAX_DIAS_REPORTE) {
      return res.status(400).json({ error: `El rango no puede pasar de ${MAX_DIAS_REPORTE} días` });
    }

    const { productos, ordenes } = await ordenesModel.getProductosVendidos({ desde, hasta });
    const lista = productos.map((p) => ({
      producto_id: Number(p.producto_id),
      nombre: p.nombre,
      cantidad: Number(p.cantidad),
      total: Number(p.total),
    }));

    res.json({
      desde,
      hasta,
      ordenes,
      unidades: lista.reduce((suma, p) => suma + p.cantidad, 0),
      total: lista.reduce((suma, p) => suma + p.total, 0),
      productos: lista,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al obtener los productos vendidos",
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
    orden[0].cancelaciones = await ordenesModel.getCancelacionesDeOrden(id);
    orden[0].cambios = await ordenesModel.getCambiosDeOrden(id);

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
    const cuerpo = req.body || {};
    const lineas = validarLineas(cuerpo.productos);

    // =========================================
    // Mesa (opcional) y cuenta abierta
    // =========================================
    let mesa = null;

    if (cuerpo.mesa !== undefined && cuerpo.mesa !== null && cuerpo.mesa !== "") {
      mesa = aEntero(cuerpo.mesa);

      if (!(mesa > 0 && mesa <= MAX_MESA)) {
        throw new ErrorDeServicio(400, "La mesa debe ser un número entero positivo");
      }
    }

    const pagaAlFinal = cuerpo.paga_al_final === true || cuerpo.paga_al_final === 1;

    if (pagaAlFinal && mesa === null) {
      throw new ErrorDeServicio(400, "Una cuenta abierta necesita una mesa");
    }

    // El mesero no cobra: solo toma pedidos de mesa que se pagan al final (los cobra el cajero)
    if (req.usuario.rol === "MESERO" && !(mesa !== null && pagaAlFinal)) {
      throw new ErrorDeServicio(
        403,
        "El mesero solo toma pedidos de mesa para pagar al final; el cobro lo hace el cajero",
      );
    }

    await exigirTurnoSiEsMesero(req);

    if (mesa !== null) {
      const fila = await ordenesModel.getMesa(mesa);

      if (!fila) {
        throw new ErrorDeServicio(404, `La mesa ${mesa} no existe`);
      }
      if (!fila.activa) {
        throw new ErrorDeServicio(409, `La ${fila.nombre} no está disponible`);
      }
      if (fila.orden_id) {
        throw new ErrorDeServicio(
          409,
          `La ${fila.nombre} ya tiene una orden abierta (${fila.codigo})`,
        );
      }
    }

    // =========================================
    // Productos y totales
    // =========================================
    const { detalleOrden, subtotalGeneral } = await armarDetalle(
      lineas,
      req.headers.authorization,
    );

    // =========================================
    // Crear orden y detalle en una sola transacción
    // =========================================
    let creada;
    try {
      creada = await ordenesModel.createOrdenConDetalle(
        subtotalGeneral,
        subtotalGeneral,
        detalleOrden,
        {
          mesa,
          pagaAlFinal,
          tomadoPor: Number(req.usuario.sub) || null,
          tomadoPorNombre: nombreDe(req.usuario).slice(0, 100),
        },
      );
    } catch (error) {
      // Otra persona tomó la mesa justo antes (lo detecta el índice único)
      if (error instanceof ordenesModel.MesaOcupadaError) {
        throw new ErrorDeServicio(409, `La mesa ${mesa} ya tiene una orden abierta`);
      }
      throw error;
    }

    const inventario = await moverInventario({
      referencia: `ORD-${creada.orden_id}-T1`,
      tipo: "VENTA",
      lineas: detalleOrden,
      authorization: req.headers.authorization,
    });

    res.status(201).json({
      mensaje: "Orden creada correctamente",
      avisos_inventario: inventario?.avisos || [],
      orden_id: creada.orden_id,
      codigo: creada.codigo,
      mesa,
      paga_al_final: pagaAlFinal,
      estado: "PENDIENTE",
      estado_pago: "PENDIENTE",
      subtotal: subtotalGeneral,
      total: subtotalGeneral,
      productos: detalleOrden,
    });
  } catch (error) {
    if (error instanceof ErrorDeServicio) {
      return res.status(error.status).json({ error: error.message, codigo: error.codigo });
    }

    console.error(error);

    res.status(500).json({
      error: "Error al crear la orden",
    });
  }
});

// Agrega una tanda de productos a una orden abierta (sin pagar ni cancelar)
router.post("/ordenes/:id/productos", async (req, res) => {
  try {
    const id = idValido(req.params.id);

    if (!id) {
      throw new ErrorDeServicio(400, "Id de orden inválido");
    }

    const lineas = validarLineas((req.body || {}).productos);

    await exigirTurnoSiEsMesero(req);

    const { detalleOrden } = await armarDetalle(
      lineas,
      req.headers.authorization,
    );

    let resultado;
    try {
      resultado = await ordenesModel.agregarProductos(id, detalleOrden, nombreDe(req.usuario).slice(0, 100));
    } catch (error) {
      if (error instanceof ordenesModel.OrdenNoModificableError) {
        if (error.motivo === "NO_ENCONTRADA") {
          throw new ErrorDeServicio(404, "Orden no encontrada");
        }
        if (error.motivo === "CANCELADA") {
          throw new ErrorDeServicio(
            409,
            "No se pueden agregar productos a una orden cancelada",
          );
        }
        throw new ErrorDeServicio(
          409,
          "La orden ya está pagada: no se le pueden agregar productos, crea una orden nueva",
        );
      }
      throw error;
    }

    const inventario = await moverInventario({
      referencia: `ORD-${id}-T${resultado.ronda}`,
      tipo: "VENTA",
      lineas: detalleOrden,
      authorization: req.headers.authorization,
    });

    res.status(201).json({
      mensaje: "Productos agregados correctamente",
      avisos_inventario: inventario?.avisos || [],
      orden_id: id,
      ronda: resultado.ronda,
      estado: resultado.estado,
      subtotal: resultado.subtotal,
      total: resultado.total,
      productos: detalleOrden,
    });
  } catch (error) {
    if (error instanceof ErrorDeServicio) {
      return res.status(error.status).json({ error: error.message, codigo: error.codigo });
    }

    console.error(error);

    res.status(500).json({
      error: "Error al agregar los productos",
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

    // Cancelar siempre lleva un motivo (el administrador lo revisa después)
    let textoMotivo;
    if (estado === "CANCELADA") {
      textoMotivo = motivoValido(req.body.motivo);
      if (!textoMotivo) {
        return res.status(400).json({ error: MENSAJE_MOTIVO });
      }
    }

    const ordenes = await ordenesModel.getOrdenById(id);

    if (!ordenes || ordenes.length === 0) {
      return res.status(404).json({
        error: "Orden no encontrada",
      });
    }

    const orden = ordenes[0];
    const pagaAlFinal = Boolean(orden.paga_al_final);

    if (!TRANSICIONES[orden.estado].includes(estado)) {
      return res.status(409).json({
        error: `No se puede pasar una orden de ${orden.estado} a ${estado}`,
      });
    }

    const exigePagoParaEntregar = REQUIERE_PAGO_PARA_ENTREGAR && !pagaAlFinal;

    if (
      estado === "ENTREGADA" &&
      exigePagoParaEntregar &&
      orden.estado_pago !== "PAGADA"
    ) {
      return res.status(409).json({
        error: "La orden no se puede entregar porque aún no está pagada",
      });
    }

    let detalleCancelado = [];

    if (estado === "CANCELADA") {
      if (orden.estado_pago === "PAGADA") {
        return res.status(409).json({
          error: "No se puede cancelar una orden que ya está pagada",
        });
      }

      // Con varias tandas, las primeras pudieron servirse ya: cancelar todo
      // borraría lo que el cliente ya consumió
      const detalle = await ordenesModel.getDetalleOrden(id);
      detalleCancelado = detalle;
      const tandas = Math.max(1, ...detalle.map((linea) => Number(linea.ronda)));

      if (tandas > 1) {
        return res.status(409).json({
          error:
            "La orden tiene varias tandas y no se puede cancelar completa; cóbrala o habla con el administrador",
        });
      }
    }

    // El UPDATE vuelve a exigir las mismas condiciones, por si alguien más
    // modificó la orden entre la consulta de arriba y este cambio
    let pagoExigido;
    if (estado === "ENTREGADA" && exigePagoParaEntregar) {
      pagoExigido = "PAGADA";
    } else if (estado === "CANCELADA") {
      pagoExigido = "PENDIENTE";
    }

    const filas =
      estado === "CANCELADA"
        ? await ordenesModel.cancelarOrden(id, {
            desde: orden.estado,
            motivo: textoMotivo,
            usuario_id: req.usuario.sub,
            usuario_nombre: nombreDe(req.usuario),
          })
        : await ordenesModel.cambiarEstado(id, orden.estado, estado, pagoExigido);

    if (filas === 0) {
      return res.status(409).json({
        error: "La orden cambió mientras se actualizaba, consúltala de nuevo",
      });
    }

    // La cancelación automática (el pedido cambió antes de cobrar) no se anota: no la decide una persona
    if (estado === "CANCELADA" && !/cancelación automática/.test(textoMotivo)) {
      auditar(req, {
        accion: "PEDIDO_CANCELADO",
        entidad: "orden",
        entidad_id: id,
        detalle: `Motivo: ${textoMotivo}`,
      });
    }

    // Si se cancela un pedido que todavía no salió de cocina, sus insumos vuelven al inventario
    // (uno que ya estaba listo se preparó: queda gastado)
    if (estado === "CANCELADA" && orden.estado === "PENDIENTE") {
      await moverInventario({
        referencia: `ORD-${id}-X`,
        tipo: "DEVOLUCION",
        lineas: detalleCancelado.map((l) => ({ producto_id: l.producto_id, cantidad: l.cantidad })),
        authorization: req.headers.authorization,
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

// Cancela unidades de un producto de una orden SIN PAGAR (aunque ya se haya entregado) con su motivo.
// Si la orden ya está pagada se pide la devolución al MS Facturación (el admin la aprueba).
// Si no queda ningún producto, la orden queda cancelada.
router.post("/ordenes/:id/cancelar-producto", async (req, res) => {
  try {
    const id = idValido(req.params.id);
    const { detalle_id, cantidad, motivo } = req.body || {};

    if (!id) {
      return res.status(400).json({ error: "Id de orden inválido" });
    }

    const detalleId = idValido(detalle_id);
    if (!detalleId) {
      return res.status(400).json({ error: "Indica qué producto se cancela (detalle_id)" });
    }

    let unidades;
    if (cantidad !== undefined && cantidad !== null && cantidad !== "") {
      unidades = aEntero(cantidad);
      if (!(unidades >= 1 && unidades <= MAX_CANTIDAD)) {
        return res.status(400).json({
          error: "La cantidad a cancelar debe ser un número entero mayor que cero",
        });
      }
    }

    const textoMotivo = motivoValido(motivo);
    if (!textoMotivo) {
      return res.status(400).json({ error: MENSAJE_MOTIVO });
    }

    const resultado = await ordenesModel.cancelarProducto(id, {
      detalle_id: detalleId,
      cantidad: unidades,
      motivo: textoMotivo,
      usuario_id: req.usuario.sub,
      usuario_nombre: nombreDe(req.usuario),
    });

    auditar(req, {
      accion: "PRODUCTO_CANCELADO",
      entidad: "orden",
      entidad_id: id,
      detalle: `${unidades ? `${unidades} unidad(es)` : "Todas las unidades"} del detalle ${detalleId}${resultado.orden_cancelada ? " (la orden quedó cancelada)" : ""}. Motivo: ${textoMotivo}`,
    });

    const { inventario, ...paraElNavegador } = resultado;
    if (inventario?.devolver) {
      await moverInventario({
        referencia: `CAN-${inventario.cancelacion_id}`,
        tipo: "DEVOLUCION",
        lineas: [{ producto_id: inventario.producto_id, cantidad: inventario.unidades }],
        authorization: req.headers.authorization,
      });
    }

    res.json({
      mensaje: resultado.orden_cancelada
        ? "Producto cancelado: como no quedaba ninguno, la orden quedó cancelada"
        : "Producto cancelado",
      ...paraElNavegador,
    });
  } catch (error) {
    if (error instanceof ordenesModel.CancelacionError) {
      return res.status(error.status).json({ error: error.message });
    }

    console.error(error);

    res.status(500).json({
      error: "Error al cancelar el producto",
    });
  }
});

// Cambia un producto de una orden YA PAGADA por otro (lo llama el MS Facturación, que cobra el
// excedente o devuelve la diferencia). La orden vuelve a preparación con el producto nuevo.
// POST /ordenes/:id/cambiar-producto   { detalle_id, cantidad?, producto_id, referencia }
router.post("/ordenes/:id/cambiar-producto", requireServicio(), async (req, res) => {
  try {
    const id = idValido(req.params.id);
    const { detalle_id, cantidad, producto_id, referencia } = req.body || {};

    if (!id) throw new ErrorDeServicio(400, "Id de orden inválido");

    const detalleId = idValido(detalle_id);
    if (!detalleId) throw new ErrorDeServicio(400, "Indica qué producto se cambia (detalle_id)");

    const productoId = idValido(producto_id);
    if (!productoId) throw new ErrorDeServicio(400, "Indica por cuál producto se cambia (producto_id)");

    let unidades;
    if (cantidad !== undefined && cantidad !== null && cantidad !== "") {
      unidades = aEntero(cantidad);
      if (!(unidades >= 1 && unidades <= MAX_CANTIDAD)) {
        throw new ErrorDeServicio(400, "La cantidad a cambiar debe ser un número entero mayor que cero");
      }
    }

    if (typeof referencia !== "string" || !/^[A-Za-z0-9-]{8,36}$/.test(referencia)) {
      throw new ErrorDeServicio(400, "La referencia del cambio no es válida");
    }

    // El producto nuevo se consulta aquí: así el precio sale siempre del catálogo
    const producto = await obtenerProducto(productoId, req.headers.authorization);
    if (producto.disponible === 0 || producto.disponible === false) {
      throw new ErrorDeServicio(409, `El producto ${producto.nombre} está agotado`);
    }
    const precio = Number(producto.precio);
    if (!Number.isSafeInteger(precio) || precio < 0) {
      throw new ErrorDeServicio(
        502,
        `El producto ${producto.nombre} no tiene un precio en pesos enteros`,
      );
    }

    const resultado = await ordenesModel.cambiarProducto(id, {
      detalle_id: detalleId,
      cantidad: unidades,
      producto: { id: productoId, nombre: producto.nombre, precio },
      referencia,
      usuario_id: req.usuario.sub,
      usuario_nombre: nombreDe(req.usuario),
    });

    // Inventario: el producto nuevo se prepara (se descuenta); el anterior solo vuelve si todavía
    // no había salido de cocina
    await moverInventario({
      referencia: `CB-${referencia}-N`,
      tipo: "VENTA",
      lineas: [{ producto_id: resultado.producto_nuevo_id, cantidad: resultado.cantidad }],
      authorization: req.headers.authorization,
    });
    if (resultado.estado_antes === "PENDIENTE") {
      await moverInventario({
        referencia: `CB-${referencia}-A`,
        tipo: "DEVOLUCION",
        lineas: [{ producto_id: resultado.producto_anterior_id, cantidad: resultado.cantidad }],
        authorization: req.headers.authorization,
      });
    }

    res.json({
      mensaje: resultado.reabierta
        ? "Producto cambiado: el pedido volvió a preparación"
        : "Producto cambiado",
      orden_id: id,
      ...resultado,
    });
  } catch (error) {
    if (error instanceof ErrorDeServicio || error instanceof ordenesModel.CambioError) {
      return res.status(error.status).json({ error: error.message });
    }

    console.error(error);

    res.status(500).json({ error: "Error al cambiar el producto" });
  }
});

// Anula una orden YA PAGADA (solo ADMIN; lo llama el MS Facturación cuando el admin aprueba
// una anulación). Queda CANCELADA y sigue PAGADA. Si ya estaba anulada responde bien, para
// poder reintentar. Una orden sin pagar no se anula: se cancela con PATCH /ordenes/:id/estado.
router.post("/ordenes/:id/anular", requireRol("ADMIN"), requireServicio(), async (req, res) => {
  try {
    const id = idValido(req.params.id);

    if (!id) {
      return res.status(400).json({
        error: "Id de orden inválido",
      });
    }

    const ordenes = await ordenesModel.getOrdenById(id);

    if (!ordenes || ordenes.length === 0) {
      return res.status(404).json({
        error: "Orden no encontrada",
      });
    }

    const orden = ordenes[0];

    if (orden.estado === "CANCELADA" && orden.estado_pago === "PAGADA") {
      return res.json({ mensaje: "La orden ya estaba anulada", ya_anulada: true });
    }

    if (orden.estado_pago !== "PAGADA") {
      return res.status(409).json({
        error: "Solo se puede anular una orden pagada; las demás se cancelan",
      });
    }

    const filas = await ordenesModel.anularPagada(id);

    if (filas === 0) {
      return res.status(409).json({
        error: "La orden cambió mientras se anulaba, consúltala de nuevo",
      });
    }

    res.json({ mensaje: "Orden anulada correctamente" });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error al anular la orden",
    });
  }
});

// Lo usa el MS Facturación al emitir (PAGADA) o al deshacer (PENDIENTE) una factura.
// Al marcar PAGADA puede enviar el subtotal que cobró: si la orden ya cambió
// (por ejemplo, le agregaron productos), el cobro se rechaza.
router.patch("/ordenes/:id/pago", requireServicio(), async (req, res) => {
  try {
    const id = idValido(req.params.id);
    const { estado_pago, subtotal } = req.body || {};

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

    let subtotalEsperado;
    if (subtotal !== undefined && subtotal !== null) {
      subtotalEsperado = Number(subtotal);

      if (!Number.isFinite(subtotalEsperado) || subtotalEsperado < 0) {
        return res.status(400).json({
          error: "El subtotal debe ser un número válido",
        });
      }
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

      if (
        subtotalEsperado !== undefined &&
        aCentavos(subtotalEsperado) !== aCentavos(orden.subtotal)
      ) {
        return res.status(409).json({
          error:
            "La orden cambió mientras se cobraba (le agregaron productos), revisa el total e inténtalo de nuevo",
        });
      }
    } else if (
      orden.estado_pago !== "PAGADA" ||
      !(orden.paga_al_final || ["PENDIENTE", "LISTA"].includes(orden.estado))
    ) {
      return res.status(409).json({
        error:
          "Solo se puede revertir el pago de una orden pagada que aún no se ha entregado",
      });
    }

    let filas;
    try {
      filas =
        estado_pago === "PAGADA"
          ? await ordenesModel.marcarPagada(id, subtotalEsperado)
          : await ordenesModel.revertirPago(id);
    } catch (error) {
      // Al reabrir una cuenta ya cerrada, su mesa pudo haber sido tomada por otra orden
      if (ordenesModel.esDuplicado(error)) {
        return res.status(409).json({
          error: "La mesa ya fue ocupada por otra orden: no se puede reabrir esta cuenta",
        });
      }
      throw error;
    }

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
