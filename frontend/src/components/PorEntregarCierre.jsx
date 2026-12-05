import { useState } from "react";
import { HandCoins, Check } from "lucide-react";
import ModalDevolver from "./ModalDevolver";
import { TIPOS_SOLICITUD } from "../utils/solicitudes";
import { formatoPesos } from "../utils/formato";

// Devoluciones aprobadas que todavía no se le han entregado al cliente. Al cerrar se pregunta por cada una:
//   "Ya la devolví" -> queda registrada en este turno y cuenta como gasto (baja el efectivo esperado).
//   "Aún no"        -> el dinero queda apartado en la caja y la entrega quien abra el siguiente turno.
//   lista: las devoluciones por entregar        aunNo: ids que el cajero marcó como "Aún no"
//   onAunNo(id): marca o desmarca "Aún no"      onEntregada(mensaje): ya se entregó una (hay que recargar el cuadre)
//   puedeResponder: false si quien cierra no es el dueño del turno (solo las ve)
function PorEntregarCierre({ lista, aunNo, onAunNo, onEntregada, puedeResponder = true, deshabilitado = false }) {
  const [entregando, setEntregando] = useState(null);

  // Sin devoluciones por entregar no se muestra nada: el cierre no se llena de avisos vacíos
  if (lista.length === 0) return null;

  const total = lista.reduce((suma, s) => suma + s.valor_devolver, 0);

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
        <HandCoins className="mt-0.5 h-5 w-5 shrink-0" />
        <span>
          Hay {lista.length} {lista.length === 1 ? "devolución aprobada" : "devoluciones aprobadas"} sin entregar al cliente (
          {formatoPesos(total)}).
          {puedeResponder
            ? " Indica si ya la devolviste: si no, ese dinero se aparta en la caja para que lo entregue el siguiente turno."
            : " Ese dinero debe quedar apartado en la caja."}
        </span>
      </p>

      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
        {lista.map((s) => {
          const respondida = aunNo.includes(s.id);
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
              <span className="min-w-0">
                <span className="block font-medium text-slate-800">
                  {TIPOS_SOLICITUD[s.tipo]} · {s.factura_codigo}
                </span>
                <span className="block text-xs text-slate-500">“{s.motivo}”</span>
                <span className="block text-xs text-slate-400">Pedida por {s.solicitado_por_nombre}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-bold tabular-nums text-slate-900">{formatoPesos(s.valor_devolver)}</span>
                {puedeResponder && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEntregando(s)}
                      disabled={deshabilitado}
                      className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Ya la devolví
                    </button>
                    <button
                      type="button"
                      onClick={() => onAunNo(s.id)}
                      disabled={deshabilitado}
                      aria-pressed={respondida}
                      className={`flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${
                        respondida
                          ? "border-amber-500 bg-amber-100 text-amber-900"
                          : "border-slate-300 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {respondida && <Check className="h-3.5 w-3.5" />}
                      Aún no
                    </button>
                  </>
                )}
              </span>
              {respondida && (
                <span className="basis-full text-xs text-amber-800">
                  Queda apartada en la caja: no la cuentes como dinero tuyo al decidir cuánto dejas.
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {entregando && (
        <ModalDevolver solicitud={entregando} onHecho={onEntregada} onCerrar={() => setEntregando(null)} />
      )}
    </div>
  );
}

export default PorEntregarCierre;
