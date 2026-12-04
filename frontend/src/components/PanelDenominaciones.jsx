import { Minus, Plus, Banknote, Coins } from "lucide-react";
import { DENOMINACIONES, MAX_CANTIDAD, totalConteo } from "../utils/denominaciones";
import { formatoPesos } from "../utils/formato";

// Panel para contar el efectivo: solo se digita CUÁNTOS billetes o monedas hay de
// cada valor y el total se calcula solo.
// conteo: { "50000": 3, ... }   onChange(nuevoConteo)
function PanelDenominaciones({ conteo, onChange, deshabilitado = false }) {
  const cantidadDe = (valor) => Number(conteo?.[valor] || 0);

  const cambiar = (valor, cantidad) => {
    const limpia = Math.min(MAX_CANTIDAD, Math.max(0, Math.floor(Number(cantidad) || 0)));
    onChange({ ...conteo, [valor]: limpia });
  };

  const total = totalConteo(conteo);

  const grupo = (tipo, titulo, Icono) => (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
        <Icono className="h-4 w-4" />
        {titulo}
      </p>
      <div className="space-y-1.5">
        {DENOMINACIONES.filter((d) => d.tipo === tipo).map(({ valor }) => {
          const cantidad = cantidadDe(valor);
          return (
            <div
              key={valor}
              className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
                cantidad > 0 ? "border-slate-300 bg-slate-50" : "border-slate-200 bg-white"
              }`}
            >
              <span className="w-20 shrink-0 text-sm font-bold text-slate-800">
                {formatoPesos(valor)}
              </span>
              <button
                type="button"
                disabled={deshabilitado || cantidad === 0}
                onClick={() => cambiar(valor, cantidad - 1)}
                aria-label={`Quitar uno de ${valor}`}
                className="cursor-pointer rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="text"
                inputMode="numeric"
                value={cantidad === 0 ? "" : String(cantidad)}
                placeholder="0"
                disabled={deshabilitado}
                onChange={(e) => cambiar(valor, e.target.value.replace(/\D/g, ""))}
                onFocus={(e) => e.target.select()}
                aria-label={`Cantidad de ${valor}`}
                className="w-16 rounded-md border border-slate-300 px-2 py-1.5 text-center text-sm font-semibold"
              />
              <button
                type="button"
                disabled={deshabilitado}
                onClick={() => cambiar(valor, cantidad + 1)}
                aria-label={`Agregar uno de ${valor}`}
                className="cursor-pointer rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
              <span className="ml-auto text-right text-sm tabular-nums text-slate-500">
                {cantidad > 0 ? formatoPesos(valor * cantidad) : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-5 md:grid-cols-2">
        {grupo("billete", "Billetes", Banknote)}
        {grupo("moneda", "Monedas", Coins)}
      </div>
      <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-300">
            Total contado
          </p>
          <p className="text-2xl font-black tabular-nums">{formatoPesos(total)}</p>
        </div>
        <button
          type="button"
          disabled={deshabilitado || total === 0}
          onClick={() => onChange({})}
          className="cursor-pointer rounded-lg border border-slate-500 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Limpiar
        </button>
      </div>
    </div>
  );
}

export default PanelDenominaciones;
