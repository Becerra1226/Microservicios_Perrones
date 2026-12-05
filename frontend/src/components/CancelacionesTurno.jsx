import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { obtenerCancelacionesDeTurno } from "../API/turnosApi";
import { nombreDeMetodo } from "../utils/metodosPago";
import { TIPOS_SOLICITUD, fechaHoraCorta } from "../utils/solicitudes";
import { formatoPesos, mensajeDe } from "../utils/formato";

// Para revisar de un vistazo lo que se anuló en un turno: pedidos y productos cancelados (con su
// motivo) y las devoluciones de dinero a clientes. Solo se lee; las decisiones se toman en otra parte.
//   turnoId: el número de un turno, o "actual" para mi turno abierto
//   devoluciones: el bloque `devoluciones` del resumen de ventas del turno ({ total, lista })
//   pendientes: cuántas solicitudes siguen sin aprobar
function CancelacionesTurno({ turnoId = "actual", devoluciones, pendientes = 0 }) {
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
  const lista = devoluciones?.lista || [];

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Pedidos y productos cancelados
        </p>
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
                <span className="shrink-0 font-bold tabular-nums text-slate-900">{formatoPesos(c.valor)}</span>
              </li>
            ))}
          </ul>
        )}
        {cancelaciones && cancelaciones.lista.length > 0 && (
          <p className="text-right text-sm text-slate-600">
            Total cancelado: <span className="font-bold text-slate-900">{formatoPesos(cancelaciones.total)}</span>
          </p>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Devoluciones de dinero a clientes
        </p>
        {lista.length === 0 ? (
          <p className="text-sm text-slate-400">No se devolvió dinero en este turno.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {lista.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  <span className="block font-medium text-slate-800">
                    {TIPOS_SOLICITUD[d.tipo]} · {d.factura_codigo}
                  </span>
                  <span className="block text-xs text-slate-500">“{d.motivo}”</span>
                  <span className="block text-xs text-slate-400">
                    {nombreDeMetodo(d.metodo_devolucion)} · {fechaHoraCorta(d.devuelto_en)}
                  </span>
                </span>
                <span className="shrink-0 font-bold tabular-nums text-slate-900">{formatoPesos(d.valor)}</span>
              </li>
            ))}
          </ul>
        )}
        {pendientes > 0 && (
          <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
            Hay {pendientes} {pendientes === 1 ? "solicitud" : "solicitudes"} sin aprobar; se resuelven aparte y no frenan el cierre.
          </p>
        )}
      </div>
    </div>
  );
}

export default CancelacionesTurno;
