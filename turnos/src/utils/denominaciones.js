// Billetes y monedas de Colombia que se cuentan en la caja (de mayor a menor).
// En Colombia no hay centavos: todo son pesos enteros.
const DENOMINACIONES = [
  100000, 50000, 20000, 10000, 5000, 2000, // billetes
  1000, 500, 200, 100, 50, // monedas
];

// Tope de unidades por denominación (evita errores de digitación absurdos)
const MAX_CANTIDAD = 100000;
// decimal(10,2) admite hasta 99.999.999; en pesos enteros el tope es este
const MAX_PESOS = 99999999;

// En Colombia no se manejan centavos: acepta un entero o un texto de solo dígitos.
function aPesos(valor) {
  let n = NaN;
  if (typeof valor === "number") n = valor;
  else if (typeof valor === "string" && /^\d+$/.test(valor.trim())) {
    n = Number(valor.trim());
  }
  return Number.isSafeInteger(n) ? n : NaN;
}

// Valida un conteo { "50000": 3, "2000": 10 } (denominación -> cantidad).
// Devuelve { conteo, total } con solo las denominaciones que tienen unidades,
// o { error } con un mensaje claro.
function validarConteo(bruto) {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { error: "El conteo debe ser un objeto con denominación y cantidad" };
  }

  const conteo = {};
  let total = 0;

  for (const [clave, cantidadBruta] of Object.entries(bruto)) {
    const denominacion = Number(clave);

    if (!DENOMINACIONES.includes(denominacion)) {
      return { error: `Denominación inválida: ${clave}` };
    }

    const cantidad = aPesos(cantidadBruta);

    if (!(cantidad >= 0 && cantidad <= MAX_CANTIDAD)) {
      return {
        error: `La cantidad de ${denominacion} debe ser un entero entre 0 y ${MAX_CANTIDAD}`,
      };
    }

    if (cantidad > 0) {
      conteo[denominacion] = cantidad;
      total += denominacion * cantidad;
    }
  }

  if (total > MAX_PESOS) {
    return { error: "El total contado es demasiado grande" };
  }

  return { conteo, total };
}

module.exports = { DENOMINACIONES, MAX_PESOS, aPesos, validarConteo };
