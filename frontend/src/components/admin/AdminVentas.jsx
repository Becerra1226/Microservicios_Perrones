import { useState, useEffect, useCallback } from "react";
import { Loader2 } from "lucide-react";
import { obtenerResumenVentas } from "../../API/facturacionApi";
import { mensajeDe, fechaLocal } from "../../utils/formato";
import ResumenDeVentas from "../ResumenDeVentas";

function AdminVentas() {
  const [desde, setDesde] = useState(() => fechaLocal());
  const [hasta, setHasta] = useState(() => fechaLocal());
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const consultar = useCallback(async (d, h) => {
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

  useEffect(() => {
    const primeraCarga = setTimeout(() => consultar(fechaLocal(), fechaLocal()), 0);
    return () => clearTimeout(primeraCarga);
  }, [consultar]);

  // Atajos de rango: cambian las fechas y consultan de una vez
  const elegirRango = (diasDesde, diasHasta = 0) => {
    const d = fechaLocal(diasDesde);
    const h = fechaLocal(diasHasta);
    setDesde(d);
    setHasta(h);
    consultar(d, h);
  };

  const esteMes = () => {
    const hoy = fechaLocal();
    const d = `${hoy.slice(0, 8)}01`;
    setDesde(d);
    setHasta(hoy);
    consultar(d, hoy);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          consultar(desde, hasta);
        }}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
      >
        <label className="block text-sm font-medium text-slate-700">
          Desde
          <input
            type="date"
            value={desde}
            max={hasta}
            onChange={(e) => setDesde(e.target.value)}
            required
            className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Hasta
          <input
            type="date"
            value={hasta}
            min={desde}
            onChange={(e) => setHasta(e.target.value)}
            required
            className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={cargando}
          className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60"
        >
          Consultar
        </button>
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => elegirRango(0)} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Hoy
          </button>
          <button type="button" onClick={() => elegirRango(1, 1)} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Ayer
          </button>
          <button type="button" onClick={() => elegirRango(6)} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Últimos 7 días
          </button>
          <button type="button" onClick={esteMes} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Este mes
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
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
    </div>
  );
}

export default AdminVentas;
