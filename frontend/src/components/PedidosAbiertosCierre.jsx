import { useState, useEffect, useCallback } from "react";
import { Loader2, RefreshCw, AlertTriangle } from "lucide-react";
import ModalMotivo from "./ModalMotivo";
import { obtenerPedidosAbiertos } from "../API/turnosApi";
import { marcarEntregada, cancelarPedido } from "../API/ordenesApi";
import { formatoPesos, mensajeDe } from "../utils/formato";

const ESTADOS = { PENDIENTE: "En preparación", LISTA: "Lista", ENTREGADA: "Entregada" };

// Un turno no se puede cerrar mientras haya pedidos abiertos (de cualquier cajero): mesas ocupadas,
// pedidos sin cobrar, o cobrados que aún no se entregan. Este aviso los lista y deja resolverlos aquí:
// marcar entregado (si ya está pagado) o cancelar con motivo (si no se cobró).
//   onCantidad(n): avisa cuántos pedidos abiertos quedan (el formulario bloquea el cierre si n > 0)
function PedidosAbiertosCierre({ onCantidad }) {
  const [pedidos, setPedidos] = useState(null);
  const [error, setError] = useState("");
  const [trabajandoId, setTrabajandoId] = useState(null);
  const [cancelando, setCancelando] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const { pedidos: lista } = await obtenerPedidosAbiertos();
      setPedidos(lista);
      setError("");
      onCantidad?.(lista.length);
    } catch (err) {
      setError(mensajeDe(err));
    }
  }, [onCantidad]);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [cargar]);

  const entregar = async (pedido) => {
    setTrabajandoId(pedido.id);
    try {
      await marcarEntregada(pedido.id);
      await cargar();
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setTrabajandoId(null);
    }
  };

  if (!pedidos && !error) {
    return (
      <div className="flex justify-center py-3 text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (pedidos && pedidos.length === 0 && !error) return null;

  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-start gap-2 text-sm font-semibold text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          {pedidos?.length
            ? `Antes de cerrar el turno hay que resolver ${pedidos.length} ${pedidos.length === 1 ? "pedido abierto" : "pedidos abiertos"}.`
            : "No se pudieron consultar los pedidos abiertos."}
        </p>
        <button
          type="button"
          onClick={cargar}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Revisar de nuevo
        </button>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <ul className="space-y-2">
        {(pedidos || []).map((p) => {
          const pagado = p.estado_pago === "PAGADA";
          return (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-sm">
              <span>
                <span className="font-bold text-slate-900">{p.mesa_nombre || (p.mesa ? `Mesa ${p.mesa}` : p.codigo)}</span>{" "}
                <span className="text-xs text-slate-400">
                  {p.codigo} · {formatoPesos(p.subtotal)}
                </span>
                <span className="block text-xs text-slate-500">
                  {ESTADOS[p.estado] || p.estado} · {pagado ? "pagado, falta entregar" : "sin cobrar"}
                </span>
              </span>
              <span className="flex gap-2">
                {pagado ? (
                  <button
                    type="button"
                    onClick={() => entregar(p)}
                    disabled={trabajandoId === p.id}
                    className="cursor-pointer rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-60"
                  >
                    Marcar entregada
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCancelando(p)}
                    className="cursor-pointer rounded-lg border border-red-300 px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50"
                  >
                    Cancelar pedido
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-amber-800">
        Si un pedido sin cobrar se debe cobrar, hazlo desde Mesas. Si tiene varias tandas, cancela producto por producto desde Mesas.
      </p>

      {cancelando && (
        <ModalMotivo
          titulo="Cancelar pedido"
          descripcion={`Vas a cancelar todo el pedido ${cancelando.codigo}. No se cobra.`}
          textoBoton="Cancelar pedido"
          placeholder="Por ejemplo: el cliente se fue sin pagar"
          onConfirmar={async ({ motivo }) => {
            await cancelarPedido(cancelando.id, motivo);
            await cargar();
          }}
          onCerrar={() => setCancelando(null)}
        />
      )}
    </div>
  );
}

export default PedidosAbiertosCierre;
