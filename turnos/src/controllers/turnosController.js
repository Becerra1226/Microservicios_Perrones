const express = require("express");
const router = express.Router();
const axios = require("axios");

const turnosModel = require("../models/turnosModel");
const { requireRol } = require("../middlewares/auth");
const { aPesos, validarConteo, MAX_PESOS } = require("../utils/denominaciones");

const MAX_NOTAS = 255;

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

// Lo que debería haber en la caja: las ventas en efectivo, más la base si el conteo la incluye
const efectivoEsperado = (turno, resumen, incluyeBase) =>
  Number(resumen.por_metodo?.EFECTIVO?.total || 0) +
  (incluyeBase ? Number(turno.base_efectivo) : 0);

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

    res.json({
      turno: darFormato(turno),
      resumen,
      esperado_con_base: efectivoEsperado(turno, resumen, true),
      esperado_sin_base: efectivoEsperado(turno, resumen, false),
    });
  } catch (error) {
    responderError(res, error, "Error al calcular el cuadre del turno");
  }
});

// =====================================
// Mis últimos turnos
// =====================================
router.get("/turnos/mios", async (req, res) => {
  try {
    const filas = await turnosModel.getTurnosDeUsuario(req.usuario.sub);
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
    const { base_efectivo, conteo } = req.body || {};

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

    const turno = await turnosModel.abrirTurno({
      usuario_id: req.usuario.sub,
      usuario_nombre: nombreDe(req.usuario),
      base,
      conteo: conteoValidado,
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
  const { conteo, incluye_base, notas } = req.body || {};

  const resultado = validarConteo(conteo);
  if (resultado.error) {
    return res.status(400).json({ error: resultado.error });
  }

  if (incluye_base !== undefined && typeof incluye_base !== "boolean") {
    return res.status(400).json({ error: "incluye_base debe ser verdadero o falso" });
  }
  const incluyeBase = incluye_base !== false;

  let textoNotas = null;
  if (notas !== undefined && notas !== null) {
    if (typeof notas !== "string" || notas.trim().length > MAX_NOTAS) {
      return res.status(400).json({
        error: `Las notas deben ser un texto de máximo ${MAX_NOTAS} caracteres`,
      });
    }
    textoNotas = notas.trim() || null;
  }

  const resumen = await obtenerResumenDeTurno(turno.id, req.headers.authorization);

  const esperado = efectivoEsperado(turno, resumen, incluyeBase);
  const contado = resultado.total;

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
    conteo_cierre: resultado.conteo,
    notas: textoNotas,
  });

  if (!cerrado) {
    return res.status(409).json({ error: "El turno ya está cerrado" });
  }

  const final = await turnosModel.getTurnoById(turno.id);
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

    const filas = await turnosModel.listarTurnos({ desde, hasta, estado });
    res.json(filas.map(darFormato));
  } catch (error) {
    responderError(res, error, "Error al consultar los turnos");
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
