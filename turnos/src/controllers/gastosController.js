const express = require("express");
const router = express.Router();

const turnosModel = require("../models/turnosModel");
const { requireRol } = require("../middlewares/auth");
const { aPesos, MAX_PESOS } = require("../utils/denominaciones");
const { fechaValida, diasEntre, MAX_DIAS_REPORTE } = require("../utils/gastosFijos");

const PERIODICIDADES = ["MENSUAL", "SEMANAL"];
const MAX_CATEGORIAS = 60;
const MAX_LISTA_GASTOS = 200;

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

    res.json(darFormatoFijo(await turnosModel.terminarFijo(id, hasta), hoy));
  } catch (error) {
    responderError(res, error, "Error al terminar el gasto fijo");
  }
});

router.delete("/gastos/fijos/:id", requireRol("ADMIN"), async (req, res) => {
  try {
    const id = validarId(req.params.id);
    if (!id) throw new Rechazo(400, "Id de gasto inválido");
    if (!(await turnosModel.borrarFijo(id))) throw new Rechazo(404, "Gasto fijo no encontrado");
    res.json({ mensaje: "Gasto fijo borrado" });
  } catch (error) {
    responderError(res, error, "Error al borrar el gasto fijo");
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
        turno_id: Number(g.turno_id),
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
