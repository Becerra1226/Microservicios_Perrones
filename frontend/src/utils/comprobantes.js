import { formatoPesos } from "./formato";

// Palabras para comparar los comprobantes anotados contra lo cobrado por transferencia
// (diferencia = comprobantes - cobrado)
export const TEXTOS_COMPROBANTES = {
  igual: "Cuadra",
  mas: (valor) => `Comprobantes de más: ${formatoPesos(valor)}`,
  menos: (valor) => `Faltan comprobantes por ${formatoPesos(valor)}`,
};
