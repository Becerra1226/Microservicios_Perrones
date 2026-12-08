// Cuentas de los gastos: fechas AAAA-MM-DD, cuánto "causa" cada día un gasto fijo y el armado
// del resumen de un periodo (variables del turno + fijos). Todo son funciones puras (sin base de
// datos) para poder probarlas solas.

const DIA_MS = 86400000;
const MAX_DIAS_REPORTE = 366;

const aMs = (fecha) => Date.parse(`${fecha}T00:00:00Z`);
const aTexto = (ms) => new Date(ms).toISOString().slice(0, 10);

// Texto AAAA-MM-DD que además sea una fecha real (no 2026-02-31)
function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const ms = aMs(texto);
  return !Number.isNaN(ms) && aTexto(ms) === texto;
}

const sumarDias = (fecha, dias) => aTexto(aMs(fecha) + dias * DIA_MS);

// Cuántos días tiene el rango (ambos extremos incluidos)
const diasEntre = (desde, hasta) => Math.round((aMs(hasta) - aMs(desde)) / DIA_MS) + 1;

// El rango anterior, del mismo largo y pegado al actual
function periodoAnterior(desde, hasta) {
  const dias = diasEntre(desde, hasta);
  return { desde: sumarDias(desde, -dias), hasta: sumarDias(desde, -1) };
}

function listaDeDias(desde, hasta) {
  const dias = [];
  for (let ms = aMs(desde); ms <= aMs(hasta); ms += DIA_MS) dias.push(aTexto(ms));
  return dias;
}

// Lo que corresponde a UN día de un gasto fijo.
//   MENSUAL: el valor se reparte entre los días del mes; SEMANAL: entre los 7 días (lunes a domingo).
// Se redondea con la cuenta acumulada, así que un mes (o semana) completo suma EXACTAMENTE el valor.
function montoDelDia(gasto, fecha) {
  const valor = Number(gasto.valor);
  let indice;
  let total;
  if (gasto.periodicidad === "SEMANAL") {
    const dia = new Date(aMs(fecha)).getUTCDay(); // 0 = domingo
    indice = dia === 0 ? 7 : dia;
    total = 7;
  } else {
    const [anio, mes, dia] = fecha.split("-").map(Number);
    indice = dia;
    total = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  }
  return Math.round((valor * indice) / total) - Math.round((valor * (indice - 1)) / total);
}

// Lo que causan los gastos fijos entre dos fechas. Cada gasto aplica desde `desde` hasta `hasta`
// (si no tiene fin, sigue vigente). Devuelve el total, lo de cada día y lo de cada gasto.
function causado(fijos, desde, hasta) {
  const porDia = new Map();
  const porGasto = new Map();
  let total = 0;
  for (const gasto of fijos) {
    const inicio = gasto.desde > desde ? gasto.desde : desde;
    const fin = gasto.hasta && gasto.hasta < hasta ? gasto.hasta : hasta;
    if (inicio > fin) continue;
    for (const dia of listaDeDias(inicio, fin)) {
      const monto = montoDelDia(gasto, dia);
      porDia.set(dia, (porDia.get(dia) || 0) + monto);
      porGasto.set(gasto.id, (porGasto.get(gasto.id) || 0) + monto);
      total += monto;
    }
  }
  return { total, porDia, porGasto };
}

const SIN_CATEGORIA = "Sin categoría";

// Arma el resumen de UN periodo.
//   filasCategoria: [{ categoria_id, total, cantidad }]  (gastos variables agrupados)
//   filasDia:       [{ fecha, total }]                   (gastos variables por día)
//   fijos:          gastos fijos que se cruzan con el rango
//   categorias:     [{ id, nombre }] todas (para poner el nombre)
function armarPeriodo({ desde, hasta, filasCategoria, filasDia, fijos, categorias }) {
  const nombres = new Map(categorias.map((c) => [Number(c.id), c.nombre]));
  const nombreDe = (id) => (id === null || id === undefined ? SIN_CATEGORIA : nombres.get(Number(id)) || SIN_CATEGORIA);
  const claveDe = (id) => (id === null || id === undefined ? null : Number(id));

  const fijosCausados = causado(fijos, desde, hasta);

  const porCategoria = new Map();
  const categoriaDe = (id) => {
    const clave = claveDe(id);
    if (!porCategoria.has(clave)) {
      porCategoria.set(clave, { categoria_id: clave, nombre: nombreDe(id), variables: 0, fijos: 0, total: 0 });
    }
    return porCategoria.get(clave);
  };

  let variablesTotal = 0;
  let variablesCantidad = 0;
  for (const fila of filasCategoria) {
    const valor = Number(fila.total);
    categoriaDe(fila.categoria_id).variables += valor;
    variablesTotal += valor;
    variablesCantidad += Number(fila.cantidad);
  }

  const fijosDetalle = [];
  for (const gasto of fijos) {
    const monto = fijosCausados.porGasto.get(gasto.id) || 0;
    if (monto === 0) continue;
    categoriaDe(gasto.categoria_id).fijos += monto;
    fijosDetalle.push({
      id: Number(gasto.id),
      nombre: gasto.nombre,
      categoria: nombreDe(gasto.categoria_id),
      periodicidad: gasto.periodicidad,
      valor: Number(gasto.valor),
      causado: monto,
    });
  }
  fijosDetalle.sort((a, b) => b.causado - a.causado || a.nombre.localeCompare(b.nombre, "es"));

  const lista = [...porCategoria.values()];
  for (const c of lista) c.total = c.variables + c.fijos;
  lista.sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, "es"));

  const variablesPorDia = new Map(filasDia.map((f) => [f.fecha, Number(f.total)]));
  const porDia = listaDeDias(desde, hasta).map((fecha) => {
    const variables = variablesPorDia.get(fecha) || 0;
    const fijo = fijosCausados.porDia.get(fecha) || 0;
    return { fecha, variables, fijos: fijo, total: variables + fijo };
  });

  return {
    desde,
    hasta,
    dias: diasEntre(desde, hasta),
    variables: { total: variablesTotal, cantidad: variablesCantidad },
    fijos: { total: fijosCausados.total },
    total: variablesTotal + fijosCausados.total,
    por_categoria: lista,
    por_dia: porDia,
    fijos_detalle: fijosDetalle,
  };
}

// Pone en cada categoría lo que valió en el periodo anterior (0 si no había) y deja un resumen
// corto del periodo anterior para comparar.
function conAnterior(actual, anterior) {
  const previo = new Map(anterior.por_categoria.map((c) => [c.categoria_id, c.total]));
  return {
    ...actual,
    por_categoria: actual.por_categoria.map((c) => ({ ...c, anterior: previo.get(c.categoria_id) || 0 })),
    anterior: {
      desde: anterior.desde,
      hasta: anterior.hasta,
      total: anterior.total,
      variables: anterior.variables.total,
      fijos: anterior.fijos.total,
    },
  };
}

module.exports = {
  MAX_DIAS_REPORTE,
  SIN_CATEGORIA,
  fechaValida,
  sumarDias,
  diasEntre,
  periodoAnterior,
  listaDeDias,
  montoDelDia,
  causado,
  armarPeriodo,
  conAnterior,
};
