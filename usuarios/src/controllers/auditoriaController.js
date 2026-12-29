const express = require("express");
const auditoriaModel = require("../models/auditoriaModel");
const { requireRol, requireServicio } = require("../middlewares/auth");

const router = express.Router();

const SERVICIOS = ["usuarios", "productos", "ordenes", "facturacion", "turnos", "inventario"];
const REGEX_ACCION = /^[A-Z][A-Z0-9_]{2,59}$/;
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DETALLE = 500;

const texto = (valor, max) => {
  if (valor === undefined || valor === null) return null;
  const s = String(valor).trim();
  return s ? s.slice(0, max) : null;
};

const fechaValida = (valor) => {
  if (!REGEX_FECHA.test(valor)) return false;
  const [a, m, d] = valor.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
};

//=======================================
// anotar una accion (solo otro servicio, con la clave interna)
// La persona sale del token que el servicio reenvia: no se puede inventar en el cuerpo.
//=======================================

router.post("/auditoria", requireServicio(), async (req, res) => {
  try {
    const { servicio, accion, entidad, entidad_id, detalle, ip } = req.body || {};

    if (!SERVICIOS.includes(servicio)) {
      return res.status(400).json({ error: "Servicio no válido" });
    }
    if (typeof accion !== "string" || !REGEX_ACCION.test(accion)) {
      return res.status(400).json({ error: "La acción debe estar en MAYUSCULAS_CON_GUION_BAJO (3 a 60 caracteres)" });
    }

    const id = await auditoriaModel.registrar({
      usuario_id: req.usuario?.sub ?? null,
      usuario_nombre: texto(req.usuario?.nombre, 150),
      rol: texto(req.usuario?.rol, 20),
      servicio,
      accion,
      entidad: texto(entidad, 40),
      entidad_id: texto(entidad_id, 40),
      detalle: texto(detalle, MAX_DETALLE),
      ip: texto(ip, 64),
    });
    return res.status(201).json({ id });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "No se pudo anotar en el registro de auditoría" });
  }
});

//=======================================
// consultar (solo ADMIN)
// ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&usuario_id=&accion=&servicio=&q=&pagina=1&limite=50
//=======================================

router.get("/auditoria", requireRol("ADMIN"), async (req, res) => {
  try {
    const { desde, hasta, usuario_id, accion, servicio, q } = req.query;
    const filtros = {};

    for (const [nombre, valor] of [["desde", desde], ["hasta", hasta]]) {
      if (valor === undefined || valor === "") continue;
      if (typeof valor !== "string" || !fechaValida(valor)) {
        return res.status(400).json({ error: `La fecha "${nombre}" debe ser AAAA-MM-DD y existir` });
      }
      filtros[nombre] = valor;
    }
    if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta) {
      return res.status(400).json({ error: "La fecha inicial no puede ser mayor que la final" });
    }

    if (usuario_id !== undefined && usuario_id !== "") {
      const n = Number(usuario_id);
      if (typeof usuario_id !== "string" || !Number.isInteger(n) || n <= 0) {
        return res.status(400).json({ error: "El usuario no es válido" });
      }
      filtros.usuario_id = n;
    }
    if (accion !== undefined && accion !== "") {
      if (typeof accion !== "string" || !REGEX_ACCION.test(accion)) {
        return res.status(400).json({ error: "La acción no es válida" });
      }
      filtros.accion = accion;
    }
    if (servicio !== undefined && servicio !== "") {
      if (typeof servicio !== "string" || !SERVICIOS.includes(servicio)) {
        return res.status(400).json({ error: "El servicio no es válido" });
      }
      filtros.servicio = servicio;
    }
    if (q !== undefined && q !== "") {
      if (typeof q !== "string" || q.trim().length > 100) {
        return res.status(400).json({ error: "La búsqueda es demasiado larga (máximo 100 letras)" });
      }
      if (q.trim()) filtros.q = q.trim();
    }

    const limite = req.query.limite === undefined || req.query.limite === "" ? 50 : Number(req.query.limite);
    const pagina = req.query.pagina === undefined || req.query.pagina === "" ? 1 : Number(req.query.pagina);
    if (!Number.isInteger(limite) || limite < 1 || limite > 200) {
      return res.status(400).json({ error: "El límite debe ser un entero entre 1 y 200" });
    }
    if (!Number.isInteger(pagina) || pagina < 1 || pagina > 100000) {
      return res.status(400).json({ error: "La página no es válida" });
    }
    filtros.limite = limite;
    filtros.offset = (pagina - 1) * limite;

    const { total, lista } = await auditoriaModel.listar(filtros);
    return res.json({ total, pagina, limite, paginas: Math.max(1, Math.ceil(total / limite)), lista });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Error al consultar el registro de auditoría" });
  }
});

module.exports = router;
