// Billetes y monedas de Colombia que se cuentan en la caja (de mayor a menor).
// Deben ser las mismas que acepta el servicio de turnos.
export const DENOMINACIONES = [
  { valor: 100000, tipo: "billete" },
  { valor: 50000, tipo: "billete" },
  { valor: 20000, tipo: "billete" },
  { valor: 10000, tipo: "billete" },
  { valor: 5000, tipo: "billete" },
  { valor: 2000, tipo: "billete" },
  { valor: 1000, tipo: "moneda" },
  { valor: 500, tipo: "moneda" },
  { valor: 200, tipo: "moneda" },
  { valor: 100, tipo: "moneda" },
  { valor: 50, tipo: "moneda" },
];

export const MAX_CANTIDAD = 100000;

// Un conteo es { "50000": 3, "2000": 10 } (denominación -> cantidad)
export const totalConteo = (conteo) =>
  Object.entries(conteo || {}).reduce(
    (suma, [valor, cantidad]) => suma + Number(valor) * Number(cantidad || 0),
    0,
  );

// Solo las denominaciones con unidades, listo para enviar al servidor
export const conteoParaEnviar = (conteo) =>
  Object.fromEntries(
    Object.entries(conteo || {}).filter(([, cantidad]) => Number(cantidad) > 0),
  );
