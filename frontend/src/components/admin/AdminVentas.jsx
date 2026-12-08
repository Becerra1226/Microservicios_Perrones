import { useState, useCallback } from "react";
import { Loader2 } from "lucide-react";
import { obtenerResumenVentas } from "../../API/facturacionApi";
import { mensajeDe } from "../../utils/formato";
import ResumenDeVentas from "../ResumenDeVentas";
import SelectorDeRango from "./SelectorDeRango";
import ProductosVendidos from "./ProductosVendidos";

function AdminVentas() {
  const [rango, setRango] = useState(null); // { desde, hasta } de la última consulta
  const [vista, setVista] = useState("resumen"); // resumen | productos
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const consultar = useCallback(async (d, h) => {
    setRango({ desde: d, hasta: h });
    setCargando(true);
    setError("");
    try {
      setResumen(await obtenerResumenVentas(d, h));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  const pestana = (clave, texto) => (
    <button
      type="button"
      onClick={() => setVista(clave)}
      aria-pressed={vista === clave}
      className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
        vista === clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
      }`}
    >
      {texto}
    </button>
  );

  return (
    <div className="space-y-6">
      <SelectorDeRango onConsultar={consultar} cargando={cargando} />

      <div className="flex gap-2">
        {pestana("resumen", "Resumen")}
        {pestana("productos", "Más vendidos")}
      </div>

      {vista === "resumen" && (
        <>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
          )}

          {cargando && (
            <div className="flex justify-center py-10 text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          )}

          {!cargando && resumen && (
            <>
              <p className="text-sm text-slate-500">
                {resumen.desde === resumen.hasta
                  ? `Ventas del ${resumen.desde}`
                  : `Ventas del ${resumen.desde} al ${resumen.hasta}`}
              </p>

              <ResumenDeVentas resumen={resumen} verSubtotal />
            </>
          )}
        </>
      )}

      {vista === "productos" && rango && <ProductosVendidos desde={rango.desde} hasta={rango.hasta} />}
    </div>
  );
}

export default AdminVentas;
