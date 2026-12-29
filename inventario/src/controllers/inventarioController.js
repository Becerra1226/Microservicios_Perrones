const express = require("express");
const router = express.Router();

const modelo = require("../models/inventarioModel");
const v = require("./validar");
const turnos = require("../utils/turnos");
const { auditar } = require("../utils/auditoria");

const { InventarioError } = modelo;
const TIPOS = ["COMPRADO", "PRODUCIDO"];

// Quién hace el movimiento: queda escrito en el historial
const quien = (req) => ({
  id: Number(req.usuario.sub) || null,
  nombre: String(req.usuario.nombre || req.usuario.correo || "Usuario").slice(0, 100),
});

const esAdmin = (req) => req.usuario.rol === "ADMIN";

// ¿Por qué esta persona no puede anular este ingreso? (null si puede). El administrador anula cualquier
// ingreso; el cajero solo uno que dio él mismo mientras tiene abierto el turno en que lo dio.
// mov: { tipo, anulado, usuario_id, creado_en }; turno: su turno abierto ({ abierto_en }) o null.
function razonParaNoAnular(mov, req, turno) {
  if (mov.tipo !== "COMPRA") return { status: 400, mensaje: "Solo se puede anular un ingreso de mercancía" };
  if (mov.anulado) return { status: 409, mensaje: "Ese ingreso ya fue anulado" };
  if (esAdmin(req)) return null;
  if (mov.usuario_id === null || mov.usuario_id !== Number(req.usuario.sub)) {
    return { status: 403, mensaje: "Solo puedes anular los ingresos que diste tú. Pídele al administrador que anule este." };
  }
  if (!turno || new Date(mov.creado_en) < new Date(turno.abierto_en)) {
    return {
      status: 403,
      mensaje: "Solo puedes anular un ingreso que diste en tu turno actual. Pídele al administrador que lo anule.",
    };
  }
  return null;
}

// Responde un error de validación con su mensaje y cualquier otro como error del servidor
function responderError(res, error, mensaje) {
  if (error instanceof InventarioError) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: mensaje });
}

// ---------- Insumos ----------
router.get("/inventario/insumos", async (req, res) => {
  try {
    res.json(await modelo.listarInsumos({ incluirInactivos: req.query.todos === "1" }));
  } catch (error) {
    responderError(res, error, "Error al consultar los insumos");
  }
});

router.get("/inventario/avisos", async (req, res) => {
  try {
    res.json(await modelo.getAvisos());
  } catch (error) {
    responderError(res, error, "Error al consultar los avisos de inventario");
  }
});

router.post("/inventario/insumos", async (req, res) => {
  try {
    const b = req.body || {};
    const tipo = b.tipo === undefined ? "COMPRADO" : b.tipo;
    if (!TIPOS.includes(tipo)) throw new InventarioError(400, "El tipo debe ser COMPRADO o PRODUCIDO");

    const creado = await modelo.crearInsumo({
      nombre: v.texto(b.nombre, "El nombre", { max: 80 }),
      unidad: v.texto(b.unidad, "La unidad", { max: 20 }),
      tipo,
      minimo: b.minimo === undefined || b.minimo === "" ? 0 : v.cantidad(b.minimo, "El mínimo", { permitirCero: true }),
    });
    auditar(req, { accion: "INSUMO_CREADO", entidad: "insumo", entidad_id: creado?.id, detalle: `${creado?.nombre ?? ""} (${tipo})` });
    res.status(201).json(creado);
  } catch (error) {
    responderError(res, error, "Error al crear el insumo");
  }
});

router.patch("/inventario/insumos/:id", async (req, res) => {
  try {
    const id = v.id(req.params.id);
    const b = req.body || {};
    const cambios = {};
    if (b.nombre !== undefined) cambios.nombre = v.texto(b.nombre, "El nombre", { max: 80 });
    if (b.unidad !== undefined) cambios.unidad = v.texto(b.unidad, "La unidad", { max: 20 });
    if (b.minimo !== undefined) cambios.minimo = v.cantidad(b.minimo, "El mínimo", { permitirCero: true });
    if (b.activo !== undefined) {
      if (typeof b.activo !== "boolean") throw new InventarioError(400, "activo debe ser true o false");
      cambios.activo = b.activo;
    }
    if (Object.keys(cambios).length === 0) throw new InventarioError(400, "No hay nada que cambiar");

    const actualizado = await modelo.actualizarInsumo(id, cambios);
    auditar(req, {
      accion: "INSUMO_EDITADO",
      entidad: "insumo",
      entidad_id: id,
      detalle: Object.entries(cambios)
        .map(([campo, valor]) => (campo === "activo" ? (valor ? "se restauró" : "se archivó") : `${campo}: ${valor}`))
        .join(", "),
    });
    res.json(actualizado);
  } catch (error) {
    responderError(res, error, "Error al actualizar el insumo");
  }
});

// Eliminar: se borra si nunca se usó; si ya tiene historial se archiva (se restaura con PATCH activo=true)
router.delete("/inventario/insumos/:id", async (req, res) => {
  try {
    const r = await modelo.eliminarInsumo(v.id(req.params.id));
    const borrado = r.resultado === "ELIMINADO";
    auditar(req, {
      accion: borrado ? "INSUMO_ELIMINADO" : "INSUMO_ARCHIVADO",
      entidad: "insumo",
      entidad_id: req.params.id,
      detalle: r.nombre,
    });
    res.json({
      eliminado: borrado,
      archivado: !borrado,
      mensaje: borrado
        ? `Insumo eliminado: ${r.nombre}`
        : `"${r.nombre}" ya tenía historial: quedó archivado (se puede restaurar desde "Ver archivados")`,
      ...(r.insumo ? { insumo: r.insumo } : {}),
    });
  } catch (error) {
    responderError(res, error, "Error al eliminar el insumo");
  }
});

router.get("/inventario/insumos/:id/movimientos", async (req, res) => {
  try {
    const id = v.id(req.params.id);
    const insumo = await modelo.getInsumo(id);
    if (!insumo) throw new InventarioError(404, "Insumo no encontrado");

    let limite = 200;
    if (req.query.limite !== undefined) {
      limite = Number(req.query.limite);
      if (!Number.isInteger(limite) || limite < 1 || limite > 1000) {
        throw new InventarioError(400, "El límite debe estar entre 1 y 1000");
      }
    }
    const movimientos = await modelo.getMovimientos(id, {
      limite,
      desde: v.fecha(req.query.desde, "La fecha inicial"),
      hasta: v.fecha(req.query.hasta, "La fecha final"),
    });

    // Qué ingresos puede anular quien consulta (el cajero, solo los suyos de su turno abierto). Si no se
    // puede saber el turno, simplemente no se ofrece anular.
    let turno = null;
    if (!esAdmin(req) && movimientos.some((m) => m.tipo === "COMPRA" && !m.anulado)) {
      try {
        turno = await turnos.turnoAbierto(req.headers.authorization);
      } catch (error) {
        if (!(error instanceof turnos.ErrorDeTurnos)) throw error;
      }
    }
    res.json({
      insumo,
      movimientos: movimientos.map((m) => ({ ...m, puede_anular: razonParaNoAnular(m, req, turno) === null })),
    });
  } catch (error) {
    responderError(res, error, "Error al consultar el historial");
  }
});

// ---------- Entradas, mermas, producción y conteo ----------
// Compra o entrada de mercancía: { insumo_id, cantidad, pago, costo_total?, nota? }
//
// `pago` dice cómo se pagó y de ahí sale el gasto:
//   CAJA            efectivo de la caja  -> gasto del turno abierto, en efectivo (baja la caja)
//   TARJETA         con tarjeta          -> gasto del turno abierto, con tarjeta
//   TRANSFERENCIA   por transferencia    -> gasto del turno abierto, por transferencia
//   FUERA_DE_CAJA   no salió de la caja (lo pagó el jefe, ya venía pago) -> gasto sin turno
// Cuando se sabe el costo (`costo_total`, pesos enteros) la compra se anota siempre como gasto, y con
// el costo se calcula el costo promedio. Solo con FUERA_DE_CAJA y un turno abierto se puede dejar sin
// costo: el stock sube, el costo promedio no cambia y no se anota ningún gasto. Sin turno abierto el
// costo es obligatorio para que la compra no se pierda de las estadísticas.
// Si no se puede anotar el gasto, la entrada igual queda registrada y la respuesta trae el aviso.
const PAGOS = {
  CAJA: { metodo_pago: "EFECTIVO", desde_caja: true },
  TARJETA: { metodo_pago: "TARJETA", desde_caja: true },
  TRANSFERENCIA: { metodo_pago: "TRANSFERENCIA", desde_caja: true },
  FUERA_DE_CAJA: { metodo_pago: "EFECTIVO", desde_caja: false },
};
const MAX_PESOS = 99999999;

function leerCostoEnPesos(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  const n = typeof valor === "number" ? valor : /^\d+$/.test(String(valor).trim()) ? Number(String(valor).trim()) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_PESOS) {
    throw new InventarioError(400, "Lo que se pagó debe ser un valor en pesos enteros, mayor que cero");
  }
  return n;
}

const formatoCantidad = (n) => Number(n).toLocaleString("es-CO", { maximumFractionDigits: 4 });

router.post("/inventario/entradas", async (req, res) => {
  try {
    const b = req.body || {};
    const insumo_id = v.id(b.insumo_id);
    const cantidad = v.cantidad(b.cantidad);
    const nota = v.texto(b.nota, "La nota", { obligatorio: false });
    const pago = typeof b.pago === "string" && Object.hasOwn(PAGOS, b.pago) ? PAGOS[b.pago] : null;
    if (!pago) throw new InventarioError(400, "Indica cómo se pagó: CAJA, TARJETA, TRANSFERENCIA o FUERA_DE_CAJA");
    const costo_total = leerCostoEnPesos(b.costo_total);
    const authorization = req.headers.authorization;

    if (costo_total === null) {
      if (pago.desde_caja) throw new InventarioError(400, "Escribe cuánto se pagó en total");
      // Sin costo solo se acepta si hay turno abierto; si no, la compra se perdería de los gastos
      let hayTurno;
      try {
        hayTurno = await turnos.tieneTurnoAbierto(authorization);
      } catch (error) {
        if (error instanceof turnos.ErrorDeTurnos) {
          throw new InventarioError(error.status, `No se pudo comprobar si hay un turno abierto. ${error.message}`);
        }
        throw error;
      }
      if (!hayTurno) {
        throw new InventarioError(
          400,
          "No hay un turno abierto. Escribe cuánto se pagó para que la compra quede anotada como gasto.",
        );
      }
    }

    const resultado = await modelo.registrarCompra({ insumo_id, cantidad, costo_total, motivo: nota, usuario: quien(req) });

    let gasto = { estado: "NINGUNO" };
    if (costo_total !== null) {
      const motivo = `Compra de inventario: ${formatoCantidad(cantidad)} ${resultado.insumo.unidad} de ${resultado.insumo.nombre}${
        nota ? ` (${nota})` : ""
      }`.slice(0, 255);
      try {
        const anotado = await turnos.anotarGastoDeCompra({ motivo, valor: costo_total, ...pago }, authorization);
        // Se guarda de cuál compra es el gasto, para poder quitarlo si la compra se anula. Si no se
        // pudiera guardar, la compra y el gasto quedan bien igual (solo no se podrá quitar solo).
        try {
          await modelo.vincularGasto(resultado.movimiento_id, anotado.gasto_id);
        } catch (errorVinculo) {
          console.error("No se pudo unir la compra con su gasto", errorVinculo);
        }
        gasto = {
          estado: anotado.en_turno ? "TURNO" : "SIN_TURNO",
          gasto_id: anotado.gasto_id,
          // Quería salir de la caja pero no hay turno: se avisa que no quedó dentro de ningún turno
          ...(pago.desde_caja && !anotado.en_turno ? { aviso: "No tienes un turno abierto, así que no quedó como gasto de un turno: quedó como gasto sin turno." } : {}),
        };
      } catch (error) {
        if (!(error instanceof turnos.ErrorDeTurnos)) console.error(error);
        gasto = {
          estado: "ERROR",
          aviso: `La entrada quedó registrada, pero no se pudo anotar el gasto${
            error instanceof turnos.ErrorDeTurnos ? ` (${error.message})` : ""
          }. Anótalo a mano.`,
        };
      }
    }

    auditar(req, {
      accion: "INGRESO_REGISTRADO",
      entidad: "insumo",
      entidad_id: insumo_id,
      detalle:
        `${formatoCantidad(cantidad)} ${resultado.insumo?.unidad ?? ""} de ${resultado.insumo?.nombre ?? ""}` +
        (costo_total ? `. Costo: ${costo_total}` : ". Sin valor") +
        (typeof b.pago === "string" ? `. Pago: ${b.pago}` : ""),
    });
    res.status(201).json({ ...resultado, gasto });
  } catch (error) {
    responderError(res, error, "Error al registrar la entrada");
  }
});

// Anular un ingreso (compra): { motivo }. Resta lo que había entrado (el ingreso queda en el historial,
// marcado como anulado y con el motivo) y quita el gasto que se anotó con esa compra. Si el gasto era
// de un turno ya cerrado, se quita igual y el cierre queda como estaba. No se puede si ya se usó parte
// de esa mercancía.
router.post("/inventario/movimientos/:id/anular", async (req, res) => {
  try {
    const id = v.id(req.params.id, "El movimiento");
    const motivo = v.texto((req.body || {}).motivo, "El motivo", { min: 3 });
    const authorization = req.headers.authorization;

    const mov = await modelo.getMovimiento(id);
    if (!mov) throw new InventarioError(404, "Movimiento no encontrado");

    let turno = null;
    if (!esAdmin(req)) {
      try {
        turno = await turnos.turnoAbierto(authorization);
      } catch (error) {
        if (error instanceof turnos.ErrorDeTurnos) {
          throw new InventarioError(error.status, `No se pudo comprobar tu turno. ${error.message}`);
        }
        throw error;
      }
    }
    const razon = razonParaNoAnular({ ...mov, anulado: mov.anulado_por_id !== null }, req, turno);
    if (razon) throw new InventarioError(razon.status, razon.mensaje);

    const resultado = await modelo.anularCompra({ movimiento_id: id, motivo, usuario: quien(req) });
    auditar(req, { accion: "INGRESO_ANULADO", entidad: "movimiento", entidad_id: id, detalle: `Motivo: ${motivo}` });

    let gasto = { estado: "NINGUNO" };
    if (resultado.gasto_id !== null) {
      try {
        const quitado = await turnos.quitarGastoDeCompra(resultado.gasto_id, authorization);
        gasto = { estado: quitado ? "QUITADO" : "YA_NO_ESTABA", gasto_id: resultado.gasto_id };
      } catch (error) {
        if (!(error instanceof turnos.ErrorDeTurnos)) console.error(error);
        gasto = {
          estado: "ERROR",
          gasto_id: resultado.gasto_id,
          aviso: `El ingreso quedó anulado, pero no se pudo quitar el gasto${
            error instanceof turnos.ErrorDeTurnos ? ` (${error.message})` : ""
          }. Quítalo a mano.`,
        };
      }
    } else if (resultado.costo_total !== null) {
      gasto = {
        estado: "SIN_VINCULO",
        aviso: "Este ingreso se dio antes de que el gasto quedara unido a la compra: si quedó un gasto de esa compra, quítalo a mano.",
      };
    }

    res.status(201).json({ ...resultado, gasto });
  } catch (error) {
    responderError(res, error, "Error al anular el ingreso");
  }
});

// Merma: { insumo_id, cantidad, motivo }
router.post("/inventario/mermas", async (req, res) => {
  try {
    const b = req.body || {};
    const resultado = await modelo.registrarMerma({
      insumo_id: v.id(b.insumo_id),
      cantidad: v.cantidad(b.cantidad),
      motivo: v.texto(b.motivo, "El motivo", { min: 3 }),
      usuario: quien(req),
    });
    auditar(req, {
      accion: "MERMA_REGISTRADA",
      entidad: "insumo",
      entidad_id: b.insumo_id,
      detalle: `${b.cantidad} perdidos. Motivo: ${String(b.motivo).trim()}`,
    });
    res.status(201).json(resultado);
  } catch (error) {
    responderError(res, error, "Error al registrar la merma");
  }
});

// Producción: { origen_id, cantidad_usada, resultado_id, cantidad_obtenida, peso_por_unidad?, notas? }
router.post("/inventario/producciones", async (req, res) => {
  try {
    const b = req.body || {};
    const resultado = await modelo.registrarProduccion({
      origen_id: v.id(b.origen_id, "El insumo que se gasta"),
      cantidad_usada: v.cantidad(b.cantidad_usada, "La cantidad gastada"),
      resultado_id: v.id(b.resultado_id, "El insumo que se produce"),
      cantidad_obtenida: v.cantidad(b.cantidad_obtenida, "La cantidad producida"),
      peso_por_unidad:
        b.peso_por_unidad === undefined || b.peso_por_unidad === null || b.peso_por_unidad === ""
          ? null
          : v.cantidad(b.peso_por_unidad, "El peso por unidad"),
      notas: v.texto(b.notas, "La nota", { obligatorio: false }),
      usuario: quien(req),
    });
    auditar(req, {
      accion: "PRODUCCION_REGISTRADA",
      entidad: "insumo",
      entidad_id: b.resultado_id,
      detalle: `Gastó ${b.cantidad_usada} del insumo ${b.origen_id} y obtuvo ${b.cantidad_obtenida}`,
    });
    res.status(201).json(resultado);
  } catch (error) {
    responderError(res, error, "Error al registrar la producción");
  }
});

router.get("/inventario/producciones", async (req, res) => {
  try {
    res.json(await modelo.getProducciones());
  } catch (error) {
    responderError(res, error, "Error al consultar las producciones");
  }
});

// Conteo físico: { items: [{ insumo_id, contado }], nota? }
router.post("/inventario/conteos", async (req, res) => {
  try {
    const b = req.body || {};
    if (!Array.isArray(b.items) || b.items.length === 0 || b.items.length > 300) {
      throw new InventarioError(400, "Indica entre 1 y 300 insumos contados");
    }
    const items = b.items.map((item) => ({
      insumo_id: v.id((item || {}).insumo_id),
      contado: v.cantidad((item || {}).contado, "Lo contado", { permitirCero: true }),
    }));
    if (new Set(items.map((i) => i.insumo_id)).size !== items.length) {
      throw new InventarioError(400, "Un insumo está repetido en el conteo");
    }

    const resultado = await modelo.registrarConteo({
      items,
      nota: v.texto(b.nota, "La nota", { obligatorio: false }),
      usuario: quien(req),
    });
    auditar(req, {
      accion: "CONTEO_REGISTRADO",
      entidad: "inventario",
      detalle: `${items.length} insumos contados, ${Array.isArray(resultado) ? resultado.length : "?"} con diferencia`,
    });
    res.status(201).json({ cambios: resultado });
  } catch (error) {
    responderError(res, error, "Error al registrar el conteo");
  }
});

// ---------- Recetas ----------
router.get("/inventario/recetas", async (req, res) => {
  try {
    res.json(await modelo.getRecetas());
  } catch (error) {
    responderError(res, error, "Error al consultar las recetas");
  }
});

// Reemplaza la receta de un producto: { ingredientes: [{ insumo_id, cantidad }] } (lista vacía = sin receta)
router.put("/inventario/recetas/:producto_id", async (req, res) => {
  try {
    const productoId = v.id(req.params.producto_id, "El producto");
    const lista = (req.body || {}).ingredientes;
    if (!Array.isArray(lista) || lista.length > 40) {
      throw new InventarioError(400, "Los ingredientes deben ser una lista de hasta 40");
    }
    const ingredientes = lista.map((i) => ({
      insumo_id: v.id((i || {}).insumo_id),
      cantidad: v.cantidad((i || {}).cantidad, "La cantidad de un ingrediente"),
    }));
    if (new Set(ingredientes.map((i) => i.insumo_id)).size !== ingredientes.length) {
      throw new InventarioError(400, "Un insumo está repetido en la receta");
    }
    const receta = await modelo.guardarReceta(productoId, ingredientes);
    auditar(req, { accion: "RECETA_GUARDADA", entidad: "producto", entidad_id: productoId, detalle: `${ingredientes.length} ingrediente(s)` });
    res.json(receta);
  } catch (error) {
    responderError(res, error, "Error al guardar la receta");
  }
});

module.exports = router;
