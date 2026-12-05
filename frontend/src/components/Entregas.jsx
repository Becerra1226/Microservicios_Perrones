import { useState, useEffect, useCallback, useRef } from "react";
import { PackageCheck, Loader2, RefreshCw, Inbox, Clock, Ban, ArrowRightLeft } from "lucide-react";
import ModalCancelarProducto from "./ModalCancelarProducto";
import ModalCambiarProducto from "./ModalCambiarProducto";
import {
  obtenerOrdenes,
  obtenerOrden,
  marcarEntregada,
} from "../API/ordenesApi";

// Cada cuánto se refresca la lista sola (por si hay varios cajeros)
const INTERVALO_MS = 15000;

const mensajeDe = (err) =>
  typeof err === "string" ? err : err?.message || "Ocurrió un error";

const formatoPesos = (valor) => `$${Number(valor).toLocaleString("es-CO")}`;

function tiempoTranscurrido(minutos) {
  if (minutos < 1) return "ahora";
  if (minutos < 60) return `hace ${minutos} min`;
  if (minutos < 1440) return `hace ${Math.floor(minutos / 60)} h`;
  return `hace ${Math.floor(minutos / 1440)} d`;
}

function Entregas() {
  const [pedidos, setPedidos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [confirmandoId, setConfirmandoId] = useState(null);
  const [entregandoId, setEntregandoId] = useState(null);
  const [aCancelar, setACancelar] = useState(null); // { orden, linea } del producto que se quiere devolver
  const [aCambiar, setACambiar] = useState(null); // { orden, linea } del producto que se quiere cambiar por otro
  const [aviso, setAviso] = useState("");
  const [ahora, setAhora] = useState(() => Date.now());

  // El detalle de una orden no cambia: se pide una sola vez por orden
  const detalles = useRef(new Map());

  const cargarPedidos = useCallback(async () => {
    try {
      // Pagados y todavía sin entregar (en preparación o ya listos)
      const lista = await obtenerOrdenes({
        estado: "PENDIENTE,LISTA",
        estado_pago: "PAGADA",
      });

      const completos = await Promise.all(
        lista.map(async (orden) => {
          if (!detalles.current.has(orden.id)) {
            try {
              const completa = await obtenerOrden(orden.id);
              detalles.current.set(orden.id, completa.detalle || []);
            } catch {
              return { ...orden, detalle: null };
            }
          }
          return { ...orden, detalle: detalles.current.get(orden.id) };
        }),
      );

      // Los más antiguos primero: es el orden en que deberían entregarse
      completos.sort(
        (a, b) => new Date(a.fecha_creacion) - new Date(b.fecha_creacion),
      );

      setPedidos(completos);
      setError("");
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarPedidos();
    const temporizador = setInterval(() => {
      setAhora(Date.now());
      cargarPedidos();
    }, INTERVALO_MS);
    return () => clearInterval(temporizador);
  }, [cargarPedidos]);

  const entregar = async (id) => {
    setEntregandoId(id);
    try {
      await marcarEntregada(id);
      setPedidos((actuales) => actuales.filter((p) => p.id !== id));
      setError("");
    } catch (err) {
      // Por ejemplo 409: otro cajero ya la entregó o la orden cambió
      setError(mensajeDe(err));
      await cargarPedidos();
    } finally {
      setEntregandoId(null);
      setConfirmandoId(null);
    }
  };

  if (cargando) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin mb-4" />
        <p className="text-sm">Cargando pedidos...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <PackageCheck className="w-6 h-6" />
            Pedidos por entregar
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {pedidos.length === 0
              ? "Todo entregado"
              : `${pedidos.length} ${pedidos.length === 1 ? "pedido pagado" : "pedidos pagados"} esperando entrega`}
            {" · "}se actualiza cada {INTERVALO_MS / 1000} segundos
          </p>
        </div>
        <button
          onClick={cargarPedidos}
          className="flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-600 hover:text-slate-900 hover:border-slate-300 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Actualizar
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {aviso && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {aviso}
        </div>
      )}

      {pedidos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-slate-400 space-y-2">
          <Inbox className="w-12 h-12 opacity-30" />
          <p className="text-sm">No hay pedidos por entregar</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pedidos.map((pedido) => {
            const creada = new Date(pedido.fecha_creacion);
            const minutos = Math.floor((ahora - creada.getTime()) / 60000);
            const esDeHoy = minutos < 1440;
            const entregando = entregandoId === pedido.id;

            return (
              <div
                key={pedido.id}
                className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between">
                  <span className="font-bold text-slate-900">
                    {pedido.codigo}
                    {pedido.mesa && (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                        Mesa {pedido.mesa}
                      </span>
                    )}
                    {pedido.estado === "LISTA" && (
                      <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        Lista
                      </span>
                    )}
                  </span>
                  <span
                    className={`flex items-center gap-1 text-xs font-medium ${minutos >= 20 && esDeHoy ? "text-amber-600" : "text-slate-400"}`}
                    title={creada.toLocaleString("es-CO")}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {esDeHoy
                      ? creada.toLocaleTimeString("es-CO", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : creada.toLocaleDateString("es-CO", {
                          day: "2-digit",
                          month: "short",
                        })}
                    {" · "}
                    {tiempoTranscurrido(minutos)}
                  </span>
                </div>

                <ul className="mt-3 flex-1 space-y-1 text-sm text-slate-700">
                  {pedido.detalle === null ? (
                    <li className="text-slate-400">
                      No se pudo cargar el detalle
                    </li>
                  ) : (
                    pedido.detalle.map((linea) => (
                      <li key={linea.id} className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {linea.cantidad}×
                        </span>
                        <span className="flex-1">{linea.nombre_producto}</span>
                        <button
                          type="button"
                          onClick={() => setACambiar({ orden: pedido, linea })}
                          title="Cambiar este producto por otro"
                          aria-label={`Cambiar ${linea.nombre_producto}`}
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ArrowRightLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setACancelar({ orden: pedido, linea })}
                          title="Devolver este producto (pide aprobación del administrador)"
                          aria-label={`Devolver ${linea.nombre_producto}`}
                          className="cursor-pointer rounded-md p-1 text-red-500 hover:bg-red-50"
                        >
                          <Ban className="h-4 w-4" />
                        </button>
                      </li>
                    ))
                  )}
                </ul>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="text-sm text-slate-500">
                    Total{" "}
                    <span className="font-semibold text-slate-900">
                      {formatoPesos(pedido.total)}
                    </span>
                  </span>
                </div>

                {confirmandoId === pedido.id ? (
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => entregar(pedido.id)}
                      disabled={entregando}
                      className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                    >
                      {entregando && <Loader2 className="w-4 h-4 animate-spin" />}
                      Sí, entregada
                    </button>
                    <button
                      onClick={() => setConfirmandoId(null)}
                      disabled={entregando}
                      className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmandoId(pedido.id)}
                    className="mt-3 w-full rounded-lg bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-700 cursor-pointer"
                  >
                    Marcar como entregada
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {aCambiar && (
        <ModalCambiarProducto
          orden={aCambiar.orden}
          linea={aCambiar.linea}
          onHecho={(mensaje) => {
            setAviso(mensaje);
            setError("");
            // El pedido cambió: su detalle guardado ya no sirve
            detalles.current.delete(aCambiar.orden.id);
            cargarPedidos();
          }}
          onCerrar={() => setACambiar(null)}
        />
      )}

      {aCancelar && (
        <ModalCancelarProducto
          orden={aCancelar.orden}
          linea={aCancelar.linea}
          onHecho={(mensaje) => {
            setAviso(mensaje);
            setError("");
          }}
          onCerrar={() => setACancelar(null)}
        />
      )}
    </div>
  );
}

export default Entregas;
