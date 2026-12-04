import { useState } from "react";
import { Loader2 } from "lucide-react";
import PanelDenominaciones from "./PanelDenominaciones";
import DiferenciaCaja from "./DiferenciaCaja";
import { conteoParaEnviar, totalConteo } from "../utils/denominaciones";
import { formatoPesos } from "../utils/formato";

// Cuadre y cierre de un turno: se cuenta el efectivo por denominaciones, se elige si el
// conteo incluye la base, y se ve al instante cuánto sobra o falta.
//   turno: el turno que se cierra          ventasEfectivo: lo cobrado en efectivo en ese turno
//   onConfirmar({ conteo, incluye_base, notas })
function FormularioCierre({ turno, ventasEfectivo, ocupado, error, onConfirmar, onCancelar }) {
  const [conteo, setConteo] = useState({});
  const [incluyeBase, setIncluyeBase] = useState(true);
  const [notas, setNotas] = useState("");

  const base = Number(turno.base_efectivo);
  const esperado = Number(ventasEfectivo) + (incluyeBase ? base : 0);
  const contado = totalConteo(conteo);
  const diferencia = contado - esperado;

  const enviar = (e) => {
    e.preventDefault();
    onConfirmar({
      conteo: conteoParaEnviar(conteo),
      incluye_base: incluyeBase,
      notas: notas.trim() || undefined,
    });
  };

  return (
    <form onSubmit={enviar} className="space-y-5">
      <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <p className="flex justify-between gap-3">
          <span className="text-slate-500">Base con que abriste</span>
          <span className="font-bold text-slate-900">{formatoPesos(base)}</span>
        </p>
        <p className="flex justify-between gap-3">
          <span className="text-slate-500">Ventas en efectivo</span>
          <span className="font-bold text-slate-900">{formatoPesos(ventasEfectivo)}</span>
        </p>
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
        <input
          type="checkbox"
          checked={incluyeBase}
          onChange={(e) => setIncluyeBase(e.target.checked)}
          disabled={ocupado}
          className="mt-0.5 h-4 w-4"
        />
        <span>
          <span className="font-semibold text-slate-800">
            Mi conteo incluye la base ({formatoPesos(base)})
          </span>
          <span className="block text-slate-500">
            Déjalo marcado si vas a contar TODO el efectivo de la caja. Desmárcalo si ya
            sacaste la base y solo cuentas lo vendido.
          </span>
        </span>
      </label>

      <PanelDenominaciones conteo={conteo} onChange={setConteo} deshabilitado={ocupado} />

      <div className="space-y-2 rounded-xl border border-slate-200 p-4">
        <p className="flex justify-between text-sm">
          <span className="text-slate-500">Efectivo esperado en caja</span>
          <span className="font-bold tabular-nums text-slate-900">{formatoPesos(esperado)}</span>
        </p>
        <p className="flex justify-between text-sm">
          <span className="text-slate-500">Efectivo contado</span>
          <span className="font-bold tabular-nums text-slate-900">{formatoPesos(contado)}</span>
        </p>
        <div className="flex items-center justify-between border-t border-slate-100 pt-2">
          <span className="text-sm font-semibold text-slate-700">Resultado</span>
          <DiferenciaCaja diferencia={diferencia} grande />
        </div>
      </div>

      <label className="block text-sm font-medium text-slate-700">
        Notas (opcional)
        <textarea
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          maxLength={255}
          rows={2}
          disabled={ocupado}
          placeholder="Por ejemplo: faltan $2.000 por un vuelto mal dado"
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </label>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancelar}
          disabled={ocupado}
          className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={ocupado}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60"
        >
          {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
          Cerrar turno
        </button>
      </div>
    </form>
  );
}

export default FormularioCierre;
