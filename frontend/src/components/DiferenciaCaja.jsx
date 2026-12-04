import { formatoPesos } from "../utils/formato";

// Etiqueta con el resultado del cuadre: cuadra, sobra o falta
function DiferenciaCaja({ diferencia, grande = false }) {
  const d = Number(diferencia);
  let estilo = "bg-emerald-50 text-emerald-700 border-emerald-200";
  let texto = "Cuadra exacto";

  if (d > 0) {
    estilo = "bg-amber-50 text-amber-700 border-amber-200";
    texto = `Sobran ${formatoPesos(d)}`;
  } else if (d < 0) {
    estilo = "bg-red-50 text-red-700 border-red-200";
    texto = `Faltan ${formatoPesos(Math.abs(d))}`;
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
