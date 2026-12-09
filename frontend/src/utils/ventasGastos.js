// Cuentas del comparativo de ventas contra gastos

import { etiquetaFecha } from "./gastos";
import { formatoPesos } from "./formato";

// Color de las ventas en las gráficas (aqua de la paleta; el azul y el naranja son de los gastos variables y fijos)
export const COLOR_VENTAS = "#00b894";

// Une lo vendido y lo gastado, día por día.
//   ventasDias: [{ fecha, ventas, devuelto }] (de /reportes/por-dia)   gastosDias: [{ fecha, variables, fijos, total }]
// Lo vendido cuenta sin propinas y descontando lo devuelto a clientes ese día; "queda" es eso menos los gastos.
export function juntarPorDia(ventasDias, gastosDias) {
  const gastosDe = new Map(gastosDias.map((g) => [g.fecha, g]));
  return ventasDias.map((v) => {
    const g = gastosDe.get(v.fecha) || { variables: 0, fijos: 0, total: 0 };
    const ventas = v.ventas - v.devuelto;
    return { fecha: v.fecha, ventas, variables: g.variables, fijos: g.fijos, gastos: g.total, queda: ventas - g.total };
  });
}

const CAMPOS = ["ventas", "variables", "fijos", "gastos", "queda"];

// Lunes (AAAA-MM-DD) de la semana de una fecha
export function lunesDe(fecha) {
  const [anio, mes, dia] = fecha.split("-").map(Number);
  const f = new Date(Date.UTC(anio, mes - 1, dia));
  return new Date(f.getTime() - ((f.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
}

// Barras del gráfico: una por día, o una por semana (lunes a domingo) si se pide así.
// -> [{ clave, etiqueta, ventas, variables, fijos, gastos, queda }]
export function barrasDe(dias, porSemana) {
  if (!porSemana) return dias.map((d) => ({ ...d, clave: d.fecha, etiqueta: etiquetaFecha(d.fecha) }));
  const grupos = [];
  for (const d of dias) {
    const lunes = lunesDe(d.fecha);
    let grupo = grupos[grupos.length - 1];
    if (!grupo || grupo.clave !== lunes) {
      grupo = { clave: lunes, etiqueta: `Semana del ${etiquetaFecha(lunes)}`, ventas: 0, variables: 0, fijos: 0, gastos: 0, queda: 0 };
      grupos.push(grupo);
    }
    for (const campo of CAMPOS) grupo[campo] += d[campo];
  }
  return grupos;
}

// Lo que va quedando (ventas menos gastos) sumado barra tras barra: [{ clave, etiqueta, queda, acumulado }]
export function acumulado(barras) {
  let suma = 0;
  return barras.map((b) => {
    suma += b.queda;
    return { clave: b.clave, etiqueta: b.etiqueta, queda: b.queda, acumulado: suma };
  });
}

// Pesos con el signo menos cuando es negativo ("-$ 12.000"); formatoPesos solo sabe de valores positivos
export const pesosConSigno = (n) => `${n < 0 ? "-" : ""}${formatoPesos(Math.abs(n))}`;

// Más de 31 días en barras diarias se vuelven ilegibles: solo se ofrece por semana
export const MAX_DIAS_POR_DIA = 31;
