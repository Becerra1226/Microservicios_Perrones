// Cuentas y textos de las estadísticas de gastos y de productos que comparten las pantallas

// Colores de las dos partes del gasto (azul y naranja de la paleta de gráficas, validados juntos)
export const COLOR_VARIABLES = "#257de0";
export const COLOR_FIJOS = "#f47230";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// "2026-12-08" -> "8 dic"
export function etiquetaFecha(fecha) {
  const [, mes, dia] = fecha.split("-").map(Number);
  return `${dia} ${MESES[mes - 1]}`;
}

// "8 dic" o "8 dic al 14 dic"
export const etiquetaRango = (desde, hasta) =>
  desde === hasta ? etiquetaFecha(desde) : `${etiquetaFecha(desde)} al ${etiquetaFecha(hasta)}`;

export const porcentaje = (parte, total) => (total > 0 ? Math.round((parte * 100) / total) : 0);

// Cómo cambió un valor frente al del periodo anterior: { texto, sentido: "sube" | "baja" | "igual" }.
// Sin nada anterior con qué comparar devuelve null.
export function cambioContra(actual, anterior) {
  if (!(anterior > 0)) return null;
  const cambio = Math.round(((actual - anterior) * 100) / anterior);
  if (cambio === 0) return { texto: "igual que antes", sentido: "igual" };
  return cambio > 0
    ? { texto: `${cambio}% más que antes`, sentido: "sube" }
    : { texto: `${Math.abs(cambio)}% menos que antes`, sentido: "baja" };
}

// Con más de un mes de días el gráfico agruparía demasiadas barras: se junta por semana (lunes a domingo).
// por_dia: [{ fecha, variables, fijos, total }] -> [{ clave, etiqueta, variables, fijos, total }]
export function agruparPorSemana(porDia) {
  const grupos = [];
  for (const dia of porDia) {
    const [anio, mes, d] = dia.fecha.split("-").map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, d));
    const atras = (fecha.getUTCDay() + 6) % 7; // lunes = 0
    const lunes = new Date(fecha.getTime() - atras * 86400000).toISOString().slice(0, 10);
    let grupo = grupos[grupos.length - 1];
    if (!grupo || grupo.clave !== lunes) {
      grupo = { clave: lunes, etiqueta: `Semana del ${etiquetaFecha(lunes)}`, variables: 0, fijos: 0, total: 0 };
      grupos.push(grupo);
    }
    grupo.variables += dia.variables;
    grupo.fijos += dia.fijos;
    grupo.total += dia.total;
  }
  return grupos;
}

// Barras del gráfico: por día hasta 31 días y por semana si es más largo
export function barrasDeGasto(porDia) {
  if (porDia.length <= 31) {
    return porDia.map((d) => ({ clave: d.fecha, etiqueta: etiquetaFecha(d.fecha), variables: d.variables, fijos: d.fijos, total: d.total }));
  }
  return agruparPorSemana(porDia);
}

export const NOMBRE_PERIODICIDAD = { MENSUAL: "cada mes", SEMANAL: "cada semana" };
