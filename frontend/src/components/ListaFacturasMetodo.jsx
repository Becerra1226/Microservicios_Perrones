import { facturasConMetodo, nombreDeMetodo } from "../utils/metodosPago";
import { formatoPesos } from "../utils/formato";

const hora = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

// Desplegable con las facturas que se pagaron (total o parcialmente) con un método.
// Sirve para encontrar cuál falta cuando no cuadran los comprobantes o las copias del datáfono.
function ListaFacturasMetodo({ facturas, metodo }) {
  const filas = facturasConMetodo(facturas, metodo);
  const nombre = nombreDeMetodo(metodo).toLowerCase();

  if (filas.length === 0) return null;

  return (
    <details className="rounded-xl border border-slate-200 text-sm">
      <summary className="cursor-pointer select-none px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50">
        Ver las {filas.length} {filas.length === 1 ? "venta" : "ventas"} por {nombre}
      </summary>
      <div className="max-h-56 overflow-y-auto border-t border-slate-100">
        <table className="w-full text-left">
          <tbody className="divide-y divide-slate-100">
            {filas.map((f) => (
              <tr key={f.id}>
                <td className="px-4 py-2 font-semibold">{f.codigo}</td>
                <td className="px-4 py-2 text-slate-500">{hora(f.fecha_facturacion)}</td>
                <td className="px-4 py-2 text-right font-bold tabular-nums">
                  {formatoPesos(f.valorDelMetodo)}
                  {!f.pagadaSoloConEl && (
                    <span className="ml-1 text-xs font-normal text-slate-400">(pago mixto)</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export default ListaFacturasMetodo;
