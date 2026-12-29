const express = require("express");
const router = express.Router();

const turnosModel = require("../models/turnosModel");
const { requireRol, requireServicio } = require("../middlewares/auth");
const { auditar } = require("../utils/auditoria");
const { aPesos, MAX_PESOS } = require("../utils/denominaciones");
const { fechaValida, diasEntre, MAX_DIAS_REPORTE } = require("../utils/gastosFijos");

const PERIODICIDADES = ["MENSUAL", "SEMANAL"];
const MAX_CATEGORIAS = 60;
const MAX_LISTA_GASTOS = 200;
const MAX_GASTOS_POR_TURNO = 200;

const nombreDe = (usuario) => usuario.nombre || usuario.correo || "Usuario";

// Error de validación con el código HTTP que corresponde
class Rechazo extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

function responderError(res, error, mensaje) {
  if (error instanceof Rechazo || error instanceof turnosModel.GastoError) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: mensaje });
}

const validarId = (valor) => {
  const id = aPesos(valor);
  return id > 0 ? id : null;
};

// Texto de entre `min` y `max` caracteres (sin espacios sobrantes)
function validarNombre(valor, etiqueta, min, max) {
  const texto = typeof valor === "string" ? valor.trim().replace(/\s+/g, " ") : "";
  if (texto.length < min || texto.length > max) {
    throw new Rechazo(400, `${etiqueta} debe tener entre ${min} y ${max} caracteres`);
  }
  return texto;
}

function validarValor(valor) {
  const pesos = aPesos(valor);
  if (!(pesos > 0 && pesos <= MAX_PESOS)) {
    throw new Rechazo(400, "El valor debe ser un entero en pesos (sin decimales) mayor que cero");
  }
  return pesos;
}

function validarFecha(valor, etiqueta) {
  if (!fechaValida(valor)) throw new Rechazo(400, `${etiqueta} debe tener el formato AAAA-MM-DD`);
  return valor;
}

// Categoría opcional: null/ausente = sin categoría; si viene, debe existir y estar activa
async function validarCategoria(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  const id = validarId(valor);
  const categoria = id ? await turnosModel.getCategoria(id) : null;
  if (!categoria) throw new Rechazo(400, "La categoría no existe");
  if (!categoria.activa) throw new Rechazo(400, "Esa categoría está desactivada");
  return Number(categoria.id);
}

const darFormatoCategoria = (c) => ({ id: Number(c.id), nombre: c.nombre, activa: Boolean(c.activa) });

const darFormatoFijo = (f, hoy) => ({
  id: Number(f.id),
  nombre: f.nombre,
  categoria_id: f.categoria_id === null ? null : Number(f.categoria_id),
  categoria: f.categoria || null,
  valor: Number(f.valor),
  periodicidad: f.periodicidad,
  desde: f.desde,
  hasta: f.hasta,
  vigente: f.desde <= hoy && (f.hasta === null || f.hasta >= hoy),
  creado_por: f.creado_por,
});

// =====================================
// Categorías de gasto
// GET  /gastos/categorias[?todas=1]  cualquiera con sesión de caja ve las activas; "todas" es del ADMIN
// =====================================
router.get("/gastos/categorias", async (req, res) => {
  try {
    const todas = req.query.todas === "1" && req.usuario.rol === "ADMIN";
    const lista = await turnosModel.listarCategorias(todas);
    res.json({ lista: lista.map(darFormatoCategoria) });
  } catch (error) {
    responderError(res, error, "Error al consultar las categorías");
  }
});

router.post("/gastos/categorias", requireRol("ADMIN"), async (req, res) => {
  try {
    const nombre = validarNombre(req.body?.nombre, "El nombre de la categoría", 2, 50);
    if ((await turnosModel.listarCategorias(true)).length >= MAX_CATEGORIAS) {
      throw new Rechazo(409, `No puede haber más de ${MAX_CATEGORIAS} categorías`);
    }
    const { id, reactivada } = await turnosModel.crearCategoria(nombre);
    const categoria = await turnosModel.getCategoria(id);
    auditar(req, {
      accion: "CATEGORIA_GASTO_CREADA",
      entidad: "categoria_gasto",
      entidad_id: id,
      detalle: `${nombre}${reactivada ? " (se reactivó una existente)" : ""}`,
    });
    res.status(reactivada ? 200 : 201).json({ ...darFormatoCategoria(categoria), reactivada });
  } catch (error) {
    responderError(res, error, "Error al crear la categoría");
  }
});

router.patch("/gastos/categorias/:id", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de categoría inválido");

    const cambios = {};
    if (req.body?.nombre !== undefined) {
      cambios.nombre = validarNombre(req.body.nombre, "El nombre de la categoría", 2, 50);
    }
    if (req.body?.activa !== undefined) {
      if (typeof req.body.activa !== "boolean") throw new Rechazo(400, '"activa" debe ser verdadero o falso');
      cambios.activa = req.body.activa;
    }
    if (Object.keys(cambios).length === 0) throw new Rechazo(400, "No hay nada que cambiar");

    const categoria = await turnosModel.actualizarCategoria(id, cambios);
    if (!categoria) throw new Rechazo(404, "Categoría no encontrada");
    auditar(req, {
      accion: "CATEGORIA_GASTO_EDITADA",
      entidad: "categoria_gasto",
      entidad_id: id,
      detalle:
        (cambios.nombre !== undefined ? `Nombre: ${cambios.nombre}. ` : "") +
        (cambios.activa !== undefined ? (cambios.activa ? "Se activó" : "Se desactivó") : ""),
    });
    res.json(darFormatoCategoria(categoria));
  } catch (error) {
    responderError(res, error, "Error al actualizar la categoría");
  }
});

// =====================================
// Gastos fijos (solo ADMIN)
// =====================================
router.get("/gastos/fijos", requireRol("ADMIN"), async (req, res) => {
  try {
    const hoy = await turnosModel.getFechaHoy();
    const lista = await turnosModel.listarFijos();
    res.json({ hoy, lista: lista.map((f) => darFormatoFijo(f, hoy)) });
  } catch (error) {
    responderError(res, error, "Error al consultar los gastos fijos");
  }
});

// { nombre, valor, periodicidad: MENSUAL|SEMANAL, categoria_id?, desde? (por defecto hoy) }
router.post("/gastos/fijos", requireRol("ADMIN"), async (req, res) => {
  try {
    const cuerpo = req.body || {};
    const nombre = validarNombre(cuerpo.nombre, "El nombre del gasto", 3, 80);
    const valor = validarValor(cuerpo.valor);
    const periodicidad = cuerpo.periodicidad ?? "MENSUAL";
    if (!PERIODICIDADES.includes(periodicidad)) {
      throw new Rechazo(400, `La periodicidad debe ser una de: ${PERIODICIDADES.join(", ")}`);
    }
    const hoy = await turnosModel.getFechaHoy();
    const desde = cuerpo.desde === undefined ? hoy : validarFecha(cuerpo.desde, "La fecha de inicio");
    const categoria_id = await validarCategoria(cuerpo.categoria_id);

    const id = await turnosModel.crearFijo({
      nombre,
      categoria_id,
      valor,
      periodicidad,
      desde,
      creado_por: nombreDe(req.usuario),
    });
    auditar(req, {
      accion: "GASTO_FIJO_CREADO",
      entidad: "gasto_fijo",
      entidad_id: id,
      detalle: `${nombre}: ${valor} ${periodicidad} desde ${desde}`,
    });
    res.status(201).json(darFormatoFijo(await turnosModel.getFijo(id), hoy));
  } catch (error) {
    responderError(res, error, "Error al crear el gasto fijo");
  }
});

// { nombre?, categoria_id? }  (para cambiar el valor se usa /valor, que conserva el historial)
router.patch("/gastos/fijos/:id", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    const cuerpo = req.body || {};

    const cambios = {};
    if (cuerpo.nombre !== undefined) cambios.nombre = validarNombre(cuerpo.nombre, "El nombre del gasto", 3, 80);
    if (cuerpo.categoria_id !== undefined) cambios.categoria_id = await validarCategoria(cuerpo.categoria_id);
    if (Object.keys(cambios).length === 0) throw new Rechazo(400, "No hay nada que cambiar");

    if (!(await turnosModel.getFijo(id))) throw new Rechazo(404, "Gasto fijo no encontrado");
    const fijo = await turnosModel.actualizarFijo(id, cambios);
    auditar(req, {
      accion: "GASTO_FIJO_EDITADO",
      entidad: "gasto_fijo",
      entidad_id: id,
      detalle: (cambios.nombre !== undefined ? `Nombre: ${cambios.nombre}. ` : "") + (cambios.categoria_id !== undefined ? "Cambió la categoría" : ""),
    });
    res.json(darFormatoFijo(fijo, await turnosModel.getFechaHoy()));
  } catch (error) {
    responderError(res, error, "Error al actualizar el gasto fijo");
  }
});

// { valor, desde? (por defecto hoy) }: el valor nuevo rige desde esa fecha y lo anterior queda como estaba
router.post("/gastos/fijos/:id/valor", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    const cuerpo = req.body || {};
    const valor = validarValor(cuerpo.valor);
    const hoy = await turnosModel.getFechaHoy();
    const desde = cuerpo.desde === undefined ? hoy : validarFecha(cuerpo.desde, "La fecha");

    const fijo = await turnosModel.cambiarValorFijo(id, valor, desde);
    if (!fijo) throw new Rechazo(404, "Gasto fijo no encontrado");
    auditar(req, {
      accion: "GASTO_FIJO_VALOR_CAMBIADO",
      entidad: "gasto_fijo",
      entidad_id: id,
      detalle: `Nuevo valor ${valor} desde ${desde}`,
    });
    res.json(darFormatoFijo(fijo, hoy));
  } catch (error) {
    responderError(res, error, "Error al cambiar el valor del gasto fijo");
  }
});

// { hasta? (por defecto hoy) }: último día en que el gasto aplica
router.post("/gastos/fijos/:id/terminar", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    const hoy = await turnosModel.getFechaHoy();
    const hasta = req.body?.hasta === undefined ? hoy : validarFecha(req.body.hasta, "La fecha");

    const actual = await turnosModel.getFijo(id);
    if (!actual) throw new Rechazo(404, "Gasto fijo no encontrado");
    if (hasta < actual.desde) throw new Rechazo(400, "No puede terminar antes de empezar");

    const terminado = await turnosModel.terminarFijo(id, hasta);
    auditar(req, { accion: "GASTO_FIJO_TERMINADO", entidad: "gasto_fijo", entidad_id: id, detalle: `Termina el ${hasta}` });
    res.json(darFormatoFijo(terminado, hoy));
  } catch (error) {
    responderError(res, error, "Error al terminar el gasto fijo");
  }
});

router.delete("/gastos/fijos/:id", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    const previoFijo = await turnosModel.getFijo(id);
    if (!(await turnosModel.borrarFijo(id))) throw new Rechazo(404, "Gasto fijo no encontrado");
    auditar(req, {
      accion: "GASTO_FIJO_ELIMINADO",
      entidad: "gasto_fijo",
      entidad_id: id,
      detalle: previoFijo ? `${previoFijo.nombre} (${previoFijo.valor})` : "Se borró un gasto fijo",
    });
    res.json({ mensaje: "Gasto fijo borrado" });
  } catch (error) {
    responderError(res, error, "Error al borrar el gasto fijo");
  }
});

// =====================================
// Compras de inventario que cuentan como gasto (las pide el servicio de inventario, con la clave
// interna y el token de quien dio el ingreso).
// POST /gastos/de-compra  { motivo, valor, metodo_pago, desde_caja }
//   * desde_caja y turno abierto del usuario -> gasto de ese turno (en efectivo baja la caja).
//   * en cualquier otro caso (no salió de la caja, o no hay turno) -> gasto SIN turno: cuenta en las
//     estadísticas como gasto variable pero no toca el cuadre de ningún turno.
// Responde { en_turno, turno_id, gasto_id }. La categoría es siempre "Proveedores e insumos".
// =====================================
const CATEGORIA_COMPRAS = "Proveedores e insumos";
const METODOS_DE_COMPRA = ["EFECTIVO", "TARJETA", "TRANSFERENCIA"];

router.post("/gastos/de-compra", requireServicio(), async (req, res) => {
  try {
    const { motivo, valor, metodo_pago, desde_caja } = req.body || {};

    const texto = typeof motivo === "string" ? motivo.trim().slice(0, 255) : "";
    if (texto.length < 3) throw new Rechazo(400, "Falta el motivo del gasto");
    const pesos = aPesos(valor);
    if (!(pesos > 0 && pesos <= MAX_PESOS)) {
      throw new Rechazo(400, "El valor del gasto debe ser un entero en pesos mayor que cero");
    }
    const metodo = metodo_pago ?? "EFECTIVO";
    if (!METODOS_DE_COMPRA.includes(metodo)) {
      throw new Rechazo(400, `El método del gasto debe ser uno de: ${METODOS_DE_COMPRA.join(", ")}`);
    }
    if (typeof desde_caja !== "boolean") throw new Rechazo(400, "Falta indicar si salió de la caja");

    const categoria = await turnosModel.getCategoriaActivaPorNombre(CATEGORIA_COMPRAS);
    const turno = desde_caja ? await turnosModel.getTurnoAbierto(req.usuario.sub) : null;

    if (turno && (await turnosModel.getGastos(turno.id)).length >= MAX_GASTOS_POR_TURNO) {
      throw new Rechazo(409, `Un turno no puede tener más de ${MAX_GASTOS_POR_TURNO} gastos`);
    }

    const gasto_id = await turnosModel.agregarGasto(turno ? turno.id : null, {
      motivo: texto,
      valor: pesos,
      metodo_pago: metodo,
      categoria_id: categoria ? Number(categoria.id) : null,
      registrado_por: nombreDe(req.usuario),
    });
    res.status(201).json({ en_turno: Boolean(turno), turno_id: turno ? Number(turno.id) : null, gasto_id: Number(gasto_id) });
  } catch (error) {
    responderError(res, error, "Error al registrar el gasto de la compra");
  }
});

// Quitar el gasto de una compra de inventario que se anuló (lo pide inventario con la clave interna).
// Funciona aunque el gasto sea de un turno ya cerrado: se quita el gasto y el cierre queda como estaba.
// Solo borra gastos que nacieron de una compra de inventario; cualquier otro responde 404.
router.delete("/gastos/de-compra/:id", requireServicio(), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    const quitado = await turnosModel.borrarGastoDeCompra(id);
    if (!quitado) throw new Rechazo(404, "Gasto de compra no encontrado");
    res.json({ ok: true, ...quitado });
  } catch (error) {
    responderError(res, error, "Error al quitar el gasto de la compra");
  }
});

// Quitar un gasto sin turno (por si se anotó mal). Los gastos de un turno se quitan desde el turno.
router.delete("/gastos/sin-turno/:id", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    if (!(await turnosModel.borrarGastoSinTurno(id))) throw new Rechazo(404, "Gasto sin turno no encontrado");
    auditar(req, { accion: "GASTO_SIN_TURNO_ELIMINADO", entidad: "gasto", entidad_id: id, detalle: "Se quitó un gasto fuera de caja" });
    res.json({ ok: true });
  } catch (error) {
    responderError(res, error, "Error al quitar el gasto");
  }
});

// =====================================
// Estadísticas de gastos (solo ADMIN)
// GET /gastos/resumen?desde=AAAA-MM-DD&hasta=AAAA-MM-DD   (por defecto: hoy)
// =====================================
router.get("/gastos/resumen", requireRol("ADMIN"), async (req, res) => {
  try {
    const hoy = await turnosModel.getFechaHoy();
    const desde = req.query.desde !== undefined ? req.query.desde : hoy;
    const hasta = req.query.hasta !== undefined ? req.query.hasta : desde;

    if (!fechaValida(desde) || !fechaValida(hasta)) {
      throw new Rechazo(400, "Las fechas deben tener el formato AAAA-MM-DD");
    }
    if (desde > hasta) throw new Rechazo(400, "La fecha inicial no puede ser posterior a la final");
    if (diasEntre(desde, hasta) > MAX_DIAS_REPORTE) {
      throw new Rechazo(400, `El rango no puede pasar de ${MAX_DIAS_REPORTE} días`);
    }

    const resumen = await turnosModel.resumenDeGastos(desde, hasta);
    const lista = await turnosModel.getGastosDelRango(desde, hasta, MAX_LISTA_GASTOS);
    res.json({
      ...resumen,
      lista: lista.map((g) => ({
        id: Number(g.id),
        turno_id: g.turno_id === null ? null : Number(g.turno_id),
        motivo: g.motivo,
        valor: Number(g.valor),
        metodo_pago: g.metodo_pago,
        categoria_id: g.categoria_id === null ? null : Number(g.categoria_id),
        categoria: g.categoria || null,
        registrado_por: g.registrado_por,
        creado_en: g.creado_en,
      })),
      lista_completa: lista.length < MAX_LISTA_GASTOS,
    });
  } catch (error) {
    responderError(res, error, "Error al calcular las estadísticas de gastos");
  }
});

module.exports = router;
