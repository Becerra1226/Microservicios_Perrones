import { useState, useEffect } from "react";
import { fechaLocal } from "../../utils/formato";

const botonAtajo =
  "cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50 disabled:opacity-60";

// Primer y último día del mes de la fecha dada (AAAA-MM-DD), `mesesAtras` meses antes
function rangoDeMes(mesesAtras = 0) {
  const hoy = new Date();
  const primero = new Date(hoy.getFullYear(), hoy.getMonth() - mesesAtras, 1);
  const ultimo = new Date(hoy.getFullYear(), hoy.getMonth() - mesesAtras + 1, 0);
  const texto = (f) =>
    `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
  return { desde: texto(primero), hasta: mesesAtras === 0 ? fechaLocal() : texto(ultimo) };
}

// Elegir un rango de fechas con atajos (hoy, ayer, 7 días, este mes, mes pasado). Consulta de una
// vez al abrir y cada vez que se cambia. `inicial`: "hoy" o "mes" (desde el día 1 hasta hoy).
//   onConsultar(desde, hasta): debe ser estable (useCallback), porque se vuelve a consultar si cambia
function SelectorDeRango({ onConsultar, cargando = false, inicial = "hoy" }) {
  const [desde, setDesde] = useState(() => (inicial === "mes" ? rangoDeMes(0).desde : fechaLocal()));
  const [hasta, setHasta] = useState(() => fechaLocal());

  useEffect(() => {
    const primeraCarga = setTimeout(() => {
      const rango = inicial === "mes" ? rangoDeMes(0) : { desde: fechaLocal(), hasta: fechaLocal() };
      onConsultar(rango.desde, rango.hasta);
    }, 0);
    return () => clearTimeout(primeraCarga);
  }, [onConsultar, inicial]);

  const elegir = (d, h) => {
    setDesde(d);
    setHasta(h);
    onConsultar(d, h);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onConsultar(desde, hasta);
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
        <button type="button" onClick={() => elegir(fechaLocal(), fechaLocal())} className={botonAtajo}>
          Hoy
        </button>
        <button type="button" onClick={() => elegir(fechaLocal(1), fechaLocal(1))} className={botonAtajo}>
          Ayer
        </button>
        <button type="button" onClick={() => elegir(fechaLocal(6), fechaLocal())} className={botonAtajo}>
          Últimos 7 días
        </button>
        <button
          type="button"
          onClick={() => {
            const r = rangoDeMes(0);
            elegir(r.desde, r.hasta);
          }}
          className={botonAtajo}
        >
          Este mes
        </button>
        <button
          type="button"
          onClick={() => {
            const r = rangoDeMes(1);
            elegir(r.desde, r.hasta);
          }}
          className={botonAtajo}
        >
          Mes pasado
        </button>
      </div>
    </form>
  );
}

export default SelectorDeRango;
