// Textos y cuentas del inventario que comparten las pantallas

// "12", "0,15" o "1.250,5": hasta 4 decimales, con la coma de Colombia
export const formatoCantidad = (valor) =>
  Number(valor).toLocaleString("es-CO", { maximumFractionDigits: 4 });

// Lo que se escribe en un campo de cantidad: número con coma o punto decimal. Devuelve el número
// (o NaN si no es un número válido y positivo). Se acepta "1,5" y "1.5".
export const leerCantidad = (texto) => {
  const limpio = String(texto ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,4})?$/.test(limpio)) return NaN;
  return Number(limpio);
};

// Deja escribir solo dígitos y un separador decimal (coma o punto)
export const soloCantidad = (texto) => {
  const t = String(texto).replace(/[^\d.,]/g, "");
  const i = t.search(/[.,]/);
  return i === -1 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/[.,]/g, "");
};

export const ESTADOS_INSUMO = {
  OK: { texto: "Bien", clase: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  BAJO: { texto: "Bajo", clase: "bg-amber-50 text-amber-700 border-amber-200" },
  AGOTADO: { texto: "Agotado", clase: "bg-red-50 text-red-700 border-red-200" },
};

// Cómo se llama cada movimiento en el historial
export const NOMBRES_MOVIMIENTO = {
  COMPRA: "Compra",
  PRODUCCION_ENTRADA: "Producción (entra)",
  PRODUCCION_SALIDA: "Producción (sale)",
  VENTA: "Pedido",
  DEVOLUCION_VENTA: "Cancelado antes de salir",
  MERMA: "Merma",
  CONTEO: "Conteo",
  AJUSTE: "Ajuste",
  ANULACION_COMPRA: "Ingreso anulado",
};

// Con una lista de productos y de recetas, el margen de cada plato: { costo, precio, ganancia, porcentaje }
// (null si el producto no tiene receta o no tiene precio)
export const margenDe = (precio, costo) => {
  const p = Number(precio);
  const c = Number(costo);
  if (!(p > 0) || !(c >= 0)) return null;
  return { costo: c, precio: p, ganancia: p - c, porcentaje: Math.round(((p - c) / p) * 100) };
};
