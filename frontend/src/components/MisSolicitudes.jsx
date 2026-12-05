import { useState } from "react";
import { HandCoins } from "lucide-react";
import ModalDevolver from "./ModalDevolver";
import { nombreDeMetodo } from "../utils/metodosPago";
import { TIPOS_SOLICITUD, ESTADOS_SOLICITUD, fechaHoraCorta } from "../utils/solicitudes";
import { formatoPesos } from "../utils/formato";

// Las solicitudes que pidió el cajero (anulaciones, cambios y devoluciones): en qué van, lo que
// respondió el administrador y, si hay dinero por devolver, el botón para confirmarlo. También salen
// las devoluciones por entregar que pidió otro cajero (marcadas con `deOtro`): el dinero está apartado
// en la caja y la entrega quien tenga turno abierto.
//   solicitudes: lista del servicio de facturación      puedeDevolver: hay turno abierto
//   onCambio(mensaje): se confirmó una devolución (la pantalla recarga)
function MisSolicitudes({ solicitudes, puedeDevolver, onCambio }) {
  const [devolviendo, setDevolviendo] = useState(null);

  if (solicitudes.length === 0) return null;

  const ordenadas = [...solicitudes].sort((a, b) => b.id - a.id).slice(0, 30);
  const porDevolver = solicitudes.filter((s) => s.por_devolver);

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-lg font-bold text-slate-900">Mis solicitudes</h3>
        <p className="text-sm text-slate-500">
          Lo que pediste anular, devolver o corregir y lo que respondió el administrador.
        </p>
      </div>

      {porDevolver.length > 0 && (
        <p className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <HandCoins className="h-5 w-5 shrink-0" />
          Hay {porDevolver.length} {porDevolver.length === 1 ? "devolución aprobada" : "devoluciones aprobadas"} por entregar
          al cliente ({formatoPesos(porDevolver.reduce((s, x) => s + x.valor_devolver, 0))}). Cuando le des el dinero,
          confírmalo aquí.
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Venta</th>
              <th className="px-4 py-3">Qué pediste</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">A devolver</th>
              <th className="px-4 py-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ordenadas.map((s) => {
              const estado = ESTADOS_SOLICITUD[s.estado];
              return (
                <tr key={s.id} className="align-top">
                  <td className="px-4 py-3 font-semibold">
                    {s.factura_codigo}
                    <span className="block text-xs font-normal text-slate-400">{fechaHoraCorta(s.creada_en)}</span>
                    {s.deOtro && (
                      <span className="block text-xs font-normal text-slate-500">Pedida por {s.solicitado_por_nombre}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-slate-800">{TIPOS_SOLICITUD[s.tipo]}</span>
                    <span className="block text-xs text-slate-500">“{s.motivo}”</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${estado.clases}`}>{estado.texto}</span>
                    {s.nota_admin && (
                      <span className="mt-1 block text-xs text-slate-500">
                        {s.resuelta_por_nombre || "Admin"}: “{s.nota_admin}”
                      </span>
                    )}
                    {s.devuelto && (
                      <span className="mt-1 block text-xs text-emerald-700">
                        Devuelto en {nombreDeMetodo(s.metodo_devolucion).toLowerCase()}
                      </span>
                    )}
                    {s.estado === "APROBADA" && s.tipo === "CAMBIO_METODO" && !s.aplicada && (
                      <span className="mt-1 block text-xs text-slate-400">
                        Venta de un turno ya cerrado: queda como nota, el cierre no cambia.
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {s.requiere_devolucion ? formatoPesos(s.valor_devolver) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {s.por_devolver && (
                      <button
                        type="button"
                        onClick={() => setDevolviendo(s)}
                        disabled={!puedeDevolver}
                        title={puedeDevolver ? "" : "Abre tu turno para confirmar la devolución"}
                        className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Ya devolví el dinero
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {devolviendo && (
        <ModalDevolver solicitud={devolviendo} onHecho={onCambio} onCerrar={() => setDevolviendo(null)} />
      )}
    </section>
  );
}

export default MisSolicitudes;
