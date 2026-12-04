import { formatoPesos } from "./formato";

export const METODOS_PAGO = [
  { clave: "EFECTIVO", nombre: "Efectivo" },
  { clave: "TARJETA", nombre: "Tarjeta" },
  { clave: "TRANSFERENCIA", nombre: "Transferencia" },
];

export const nombreDeMetodo = (clave) =>
  METODOS_PAGO.find((m) => m.clave === clave)?.nombre || clave;

// Facturas que tienen al menos un pago con ese método, cada una con lo que se pagó por él
// (una factura puede pagarse con varios métodos, o con dos transferencias).
// facturas: la lista de un resumen de ventas (cada una con su arreglo "pagos").
export function facturasConMetodo(facturas, metodo) {
  return facturas
    .map((f) => {
      const pagos = (f.pagos || []).filter((p) => p.metodo_pago === metodo);
      return {
        ...f,
        pagosDelMetodo: pagos.length,
        valorDelMetodo: pagos.reduce((suma, p) => suma + p.valor, 0),
        pagadaSoloConEl: pagos.length === (f.pagos || []).length,
      };
    })
    .filter((f) => f.pagosDelMetodo > 0);
}

// Palabras para comparar el valor del datáfono contra lo cobrado con tarjeta
export const TEXTOS_VALOR_DATAFONO = {
  igual: "Cuadra",
  mas: (valor) => `El datáfono tiene ${formatoPesos(valor)} de más`,
  menos: (valor) => `Al datáfono le faltan ${formatoPesos(valor)}`,
};
