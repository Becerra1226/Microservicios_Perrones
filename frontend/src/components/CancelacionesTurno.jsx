import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { obtenerCancelacionesDeTurno } from "../API/turnosApi";
import { salioDeCocina, totalPerdido } from "../utils/cancelaciones";
import { fechaHoraCorta } from "../utils/solicitudes";
import { formatoPesos, mensajeDe } from "../utils/formato";

// Lo que se canceló en un turno (pedidos y productos) con su motivo, para revisarlo con calma.
// No hace parte del cierre. Solo el valor de lo que ya había salido es una pérdida: lo que se canceló
// antes de salir de la cocina se muestra sin valor.
//   turnoId: el número de un turno, o "actual" para mi turno abierto
function CancelacionesTurno({ turnoId = "actual" }) {
  const [datos, setDatos] = useState({ cancelaciones: null, error: "" });

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      obtenerCancelacionesDeTurno(turnoId)
        .then((cancelaciones) => activo && setDatos({ cancelaciones, error: "" }))
        .catch((err) => activo && setDatos({ cancelaciones: null, error: mensajeDe(err) }));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [turnoId]);

  const { cancelaciones, error } = datos;
  const perdido = cancelaciones ? totalPerdido(cancelaciones.lista) : 0;

  return (
    <div className="space-y-2">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}
      {!cancelaciones && !error && (
        <div className="flex justify-center py-2 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
      {cancelaciones && cancelaciones.lista.length === 0 && (
        <p className="text-sm text-slate-400">No se canceló nada en este turno.</p>
      )}
      {cancelaciones && cancelaciones.lista.length > 0 && (
        <>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {cancelaciones.lista.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  <span className="block font-medium text-slate-800">
                    {c.tipo === "PRODUCTO"
                      ? `${c.cantidad} × ${c.nombre_producto} (${c.codigo})`
                      : `Pedido ${c.codigo} completo`}
                  </span>
                  <span className="block text-xs text-slate-500">“{c.motivo}”</span>
                  <span className="block text-xs text-slate-400">{fechaHoraCorta(c.creada_en)}</span>
                </span>
                {salioDeCocina(c) ? (
                  <span className="shrink-0 font-bold tabular-nums text-slate-900">{formatoPesos(c.valor)}</span>
                ) : (
                  <span className="shrink-0 text-xs text-slate-400">No alcanzó a salir</span>
                )}
              </li>
            ))}
          </ul>
          {perdido > 0 && (
            <p className="text-right text-sm text-slate-600">
              Perdido (ya había salido): <span className="font-bold text-slate-900">{formatoPesos(perdido)}</span>
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default CancelacionesTurno;
