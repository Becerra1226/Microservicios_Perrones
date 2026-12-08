// Validaciones de lo que llega del navegador. Cada función devuelve el valor limpio o lanza un
// InventarioError(400) con un mensaje que se pueda mostrar tal cual.
const { InventarioError } = require("../models/inventarioModel");

const MAX_CANTIDAD = 99999999;

// Número positivo con hasta 4 decimales (acepta número o texto como "1.5")
function cantidad(valor, nombre = "La cantidad", { permitirCero = false } = {}) {
  const texto = typeof valor === "string" ? valor.trim().replace(",", ".") : valor;
  const n = typeof texto === "number" ? texto : /^\d+(\.\d+)?$/.test(texto || "") ? Number(texto) : NaN;

  if (!Number.isFinite(n) || (permitirCero ? n < 0 : n <= 0)) {
    throw new InventarioError(400, `${nombre} debe ser un número ${permitirCero ? "mayor o igual a cero" : "mayor que cero"}`);
  }
  if (n > MAX_CANTIDAD) {
    throw new InventarioError(400, `${nombre} es demasiado grande`);
  }
  if (Math.abs(Math.round(n * 10000) / 10000 - n) > 1e-9) {
    throw new InventarioError(400, `${nombre} admite hasta 4 decimales`);
  }
  return Math.round(n * 10000) / 10000;
}

function id(valor, nombre = "El insumo") {
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new InventarioError(400, `${nombre} no es válido`);
  }
  return n;
}

// Texto sin caracteres de control y entre min y max letras
function texto(valor, nombre, { min = 1, max = 255, obligatorio = true } = {}) {
  if (valor === undefined || valor === null || valor === "") {
    if (obligatorio) throw new InventarioError(400, `${nombre} es obligatorio`);
    return null;
  }
  if (typeof valor !== "string") throw new InventarioError(400, `${nombre} no es válido`);
  // eslint-disable-next-line no-control-regex
  const limpio = valor.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (limpio.length < min || limpio.length > max) {
    throw new InventarioError(
      400,
      min > 1 ? `${nombre} debe tener entre ${min} y ${max} letras` : `${nombre} debe tener hasta ${max} letras`,
    );
  }
  return limpio;
}

function fecha(valor, nombre) {
  if (valor === undefined || valor === null || valor === "") return undefined;
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || Number.isNaN(Date.parse(valor))) {
    throw new InventarioError(400, `${nombre} debe tener el formato AAAA-MM-DD`);
  }
  return valor;
}

module.exports = { cantidad, id, texto, fecha };
