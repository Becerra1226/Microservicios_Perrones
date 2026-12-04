import { formatoPesos } from "../utils/formato";

const TEXTOS_CAJA = {
  igual: "Cuadra exacto",
  mas: (valor) => `Sobran ${formatoPesos(valor)}`,
  menos: (valor) => `Faltan ${formatoPesos(valor)}`,
};

// Etiqueta con el resultado de una comparación: cuadra (verde), sobra (ámbar) o falta (rojo).
// "textos" permite cambiar las palabras (por ejemplo, para los comprobantes).
function DiferenciaCaja({ diferencia, grande = false, textos = TEXTOS_CAJA }) {
  const d = Number(diferencia);
  let estilo = "bg-emerald-50 text-emerald-700 border-emerald-200";
  let texto = textos.igual;

  if (d > 0) {
    estilo = "bg-amber-50 text-amber-700 border-amber-200";
    texto = textos.mas(d);
  } else if (d < 0) {
    estilo = "bg-red-50 text-red-700 border-red-200";
    texto = textos.menos(Math.abs(d));
  }

  return (
    <span
      className={`inline-block rounded-lg border px-3 py-1 font-bold ${estilo} ${
        grande ? "text-lg" : "text-sm"
      }`}
    >
      {texto}
    </span>
  );
}

export default DiferenciaCaja;
