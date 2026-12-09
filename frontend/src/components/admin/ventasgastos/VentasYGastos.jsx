import { useState, useCallback } from "react";
import SelectorDeRango from "../SelectorDeRango";
import ProductosVendidos from "../ProductosVendidos";
import GastosFijos from "../gastos/GastosFijos";
import CategoriasGasto from "../gastos/CategoriasGasto";
import ComparativoVentasGastos from "./ComparativoVentasGastos";

const PESTANAS = [
  { clave: "resumen", texto: "Ventas y gastos", conRango: true },
  { clave: "productos", texto: "Más vendidos", conRango: true },
  { clave: "fijos", texto: "Gastos fijos", conRango: false },
  { clave: "categorias", texto: "Categorías", conRango: false },
];

// Lo que entra y lo que sale del negocio en una sola sección: el comparativo de ventas contra gastos con sus
// gráficas, el ranking de productos y la configuración de los gastos (fijos y categorías).
// Las ventas de un cajero o de un turno se consultan en "Mi turno y ventas".
function VentasYGastos() {
  const [pestana, setPestana] = useState("resumen");
  const [rango, setRango] = useState(null); // { desde, hasta } de la última consulta
  const conRango = PESTANAS.find((p) => p.clave === pestana).conRango;

  const consultar = useCallback((desde, hasta) => setRango({ desde, hasta }), []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {PESTANAS.map((p) => (
          <button
            key={p.clave}
            type="button"
            onClick={() => setPestana(p.clave)}
            aria-pressed={pestana === p.clave}
            className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
              pestana === p.clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            {p.texto}
          </button>
        ))}
      </div>

      {/* El selector queda montado aunque se cambie de pestaña, para no perder el rango elegido */}
      <div hidden={!conRango}>
        <SelectorDeRango onConsultar={consultar} inicial="mes" />
      </div>

      {pestana === "resumen" && rango && <ComparativoVentasGastos desde={rango.desde} hasta={rango.hasta} />}
      {pestana === "productos" && rango && <ProductosVendidos desde={rango.desde} hasta={rango.hasta} />}
      {pestana === "fijos" && <GastosFijos />}
      {pestana === "categorias" && <CategoriasGasto />}
    </div>
  );
}

export default VentasYGastos;
