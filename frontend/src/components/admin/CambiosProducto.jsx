import { useState, useEffect, useCallback } from "react";
import { Loader2 } from "lucide-react";
import { listarCambios } from "../../API/facturacionApi";
import { nombreDeMetodo } from "../../utils/metodosPago";
import { fechaHoraCorta } from "../../utils/solicitudes";
import { formatoPesos, mensajeDe, fechaLocal } from "../../utils/formato";

// Cambios de producto en ventas ya pagadas: los hace el cajero al instante y aquí el administrador
// ve qué se cambió por qué, quién lo hizo, el motivo y la diferencia cobrada o entregada.
function CambiosProducto() {
  const [desde, setDesde] = useState(() => fechaLocal(29));
  const [hasta, setHasta] = useState(() => fechaLocal());
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");

  const consultar = useCallback(async (d, h) => {
    setDatos(null);
    try {
      setDatos(await listarCambios({ desde: d, hasta: h }));
      setError("");
    } catch (err) {
      setError(mensajeDe(err));
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(() => consultar(fechaLocal(29), fechaLocal()), 0);
    return () => clearTimeout(carga);
  }, [consultar]);

  const lista = datos?.lista || [];

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          consultar(desde, hasta);
        }}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
      >
        <label className="block text-sm font-medium text-slate-700">
          Desde
          <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} required className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Hasta
          <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} required className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <button type="submit" className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700">
          Consultar
        </button>
      </form>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {!datos && !error && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {datos && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Venta</th>
                <th className="px-4 py-3">Cambio</th>
                <th className="px-4 py-3">Motivo</th>
                <th className="px-4 py-3">Quién</th>
                <th className="px-4 py-3 text-right">Diferencia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lista.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    No hubo cambios de producto en ese rango.
                  </td>
                </tr>
              )}
              {lista.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{fechaHoraCorta(c.creado_en)}</td>
                  <td className="px-4 py-3 font-semibold">{c.factura_codigo}</td>
                  <td className="px-4 py-3">
                    {c.detalle?.cantidad}× {c.detalle?.anterior?.nombre} → {c.detalle?.nuevo?.nombre}
                    <span className="block text-xs text-slate-400">
                      {formatoPesos(c.detalle?.anterior?.precio)} → {formatoPesos(c.detalle?.nuevo?.precio)} cada uno
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">“{c.motivo}”</td>
                  <td className="px-4 py-3">{c.usuario_nombre}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {c.diferencia === 0 ? (
                      <span className="text-slate-300">—</span>
                    ) : (
                      <>
                        <span className={c.diferencia > 0 ? "font-semibold text-amber-800" : "font-semibold text-sky-800"}>
                          {c.diferencia > 0 ? "+" : "−"}
                          {formatoPesos(Math.abs(c.diferencia))}
                        </span>
                        <span className="block text-xs text-slate-400">
                          {c.diferencia > 0 ? "cobrado" : "entregado"} en {nombreDeMetodo(c.metodo_pago).toLowerCase()}
                        </span>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            {lista.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-bold">
                <tr>
                  <td className="px-4 py-3" colSpan={5}>
                    {lista.length} {lista.length === 1 ? "cambio" : "cambios"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="block text-xs font-normal text-slate-500">Cobrado / entregado</span>
                    {formatoPesos(datos.excedente)} / {formatoPesos(datos.devuelto)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <p className="text-xs text-slate-400">
        Estos cambios no necesitan aprobación: el cajero los hace al momento, el pedido vuelve a preparación y la diferencia
        entra al cuadre de su turno. Aquí puedes revisar si alguno te parece raro.
      </p>
    </div>
  );
}

export default CambiosProducto;
