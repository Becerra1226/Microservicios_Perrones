import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Loader2,
  RefreshCw,
  Plus,
  X,
  Ban,
  Banknote,
  CheckCircle2,
  Bell,
  Undo2,
  Clock,
  ArrowRightLeft,
  Printer,
} from "lucide-react";
import { obtenerMesas, obtenerMesa, cambiarEstado, cancelarPedido, obtenerTurnoAbierto } from "../API/ordenesApi";
import ModalMotivo from "./ModalMotivo";
import ModalCancelarProducto from "./ModalCancelarProducto";
import ModalCambiarProducto from "./ModalCambiarProducto";
import { leerIntento, borrarIntento } from "../utils/ventaEnCurso";
import { leerNotas, leerQuienTomo, limpiarNotasViejas } from "../utils/notasPedido";
import { armarComanda, imprimirComanda, lineasDeDetalle } from "../utils/comanda";
import { esMesero } from "../utils/rol";

// Cada cuánto se refresca el tablero solo (por si hay varios cajeros)
const INTERVALO_MS = 10000;

const mensajeDe = (err) =>
  typeof err === "string" ? err : err?.message || "Ocurrió un error";

const formatoPesos = (valor) => `$${Number(valor).toLocaleString("es-CO")}`;

function tiempoTranscurrido(minutos) {
  if (minutos < 1) return "ahora";
  if (minutos < 60) return `hace ${minutos} min`;
  return `hace ${Math.floor(minutos / 60)} h`;
}

// Cómo se ve cada situación de una mesa en el tablero
function situacion(orden) {
  if (!orden) {
    return {
      texto: "Libre",
      caja: "bg-white border-slate-200 hover:border-slate-400",
      texto_color: "text-slate-400",
    };
  }
  if (orden.estado === "LISTA") {
    return {
      texto: "Lista",
      caja: "bg-emerald-50 border-emerald-400 ring-2 ring-emerald-300 hover:border-emerald-500",
      texto_color: "text-emerald-700",
    };
  }
  if (orden.estado === "ENTREGADA") {
    return {
      texto: "Entregada",
      caja: "bg-indigo-50 border-indigo-300 hover:border-indigo-500",
      texto_color: "text-indigo-700",
    };
  }
  return {
    texto: "En preparación",
    caja: "bg-amber-50 border-amber-300 hover:border-amber-500",
    texto_color: "text-amber-700",
  };
}

// Agrupa las líneas de la orden por tanda: [[1, [líneas]], [2, [líneas]]]
function agruparPorTanda(lineas) {
  const tandas = new Map();
  lineas.forEach((linea) => {
    const ronda = Number(linea.ronda) || 1;
    if (!tandas.has(ronda)) tandas.set(ronda, []);
    tandas.get(ronda).push(linea);
  });
  return [...tandas.entries()].sort((a, b) => a[0] - b[0]);
}

function Mesas() {
  const navigate = useNavigate();

  const [mesas, setMesas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [ahora, setAhora] = useState(() => Date.now());

  // Panel de una mesa
  const [seleccionada, setSeleccionada] = useState(null); // número de la mesa abierta
  const [detalle, setDetalle] = useState(null); // esa mesa con el detalle de su orden
  const [errorPanel, setErrorPanel] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [confirmandoCancelar, setConfirmandoCancelar] = useState(false); // ventana "cancelar pedido" abierta
  const [lineaACancelar, setLineaACancelar] = useState(null); // línea cuyo producto se quiere cancelar
  const [lineaACambiar, setLineaACambiar] = useState(null); // línea cuyo producto se cambia por otro (pedido ya pagado)
  const [aviso, setAviso] = useState(""); // resultado de la última cancelación
  // Solo para el mesero: sin un turno de caja abierto no puede tomar pedidos (false = no hay turno)
  const [turnoAbierto, setTurnoAbierto] = useState(true);

  // Para que una respuesta tardía no pise el panel de otra mesa
  const seleccionadaRef = useRef(null);

  const cargarDetalle = useCallback(async (numero) => {
    try {
      const mesa = await obtenerMesa(numero);
      if (seleccionadaRef.current === numero) {
        setDetalle(mesa);
        setErrorPanel("");
      }
    } catch (err) {
      if (seleccionadaRef.current === numero) setErrorPanel(mensajeDe(err));
    }
  }, []);

  const cargar = useCallback(async () => {
    try {
      const lista = await obtenerMesas();
      setMesas(lista);
      setError("");

      // El mesero necesita que alguien tenga la caja abierta; se revisa con cada refresco
      if (esMesero()) {
        const hay = await obtenerTurnoAbierto();
        if (hay !== null) setTurnoAbierto(hay);
      }

      // Las notas de pedidos que ya se cerraron no hacen falta
      limpiarNotasViejas(
        new Set(lista.filter((m) => m.orden).map((m) => m.orden.id)),
      );
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  // Refresca el tablero y, si hay un panel abierto, también ese panel
  const refrescar = useCallback(async () => {
    await cargar();
    if (seleccionadaRef.current !== null) {
      await cargarDetalle(seleccionadaRef.current);
    }
  }, [cargar, cargarDetalle]);

  useEffect(() => {
    const primeraCarga = setTimeout(cargar, 0);
    const temporizador = setInterval(() => {
      setAhora(Date.now());
      refrescar();
    }, INTERVALO_MS);
    return () => {
      clearTimeout(primeraCarga);
      clearInterval(temporizador);
    };
  }, [cargar, refrescar]);

  const abrirPanel = (mesa) => {
    // Mesa libre: no hay nada que ver, se pasa directo a tomar el pedido
    if (!mesa.orden) {
      if (esMesero() && !turnoAbierto) return; // el aviso de arriba explica por qué
      navigate("/pedido", { state: { mesa: mesa.numero } });
      return;
    }

    seleccionadaRef.current = mesa.numero;
    setSeleccionada(mesa.numero);
    setDetalle(null);
    setErrorPanel("");
    setAviso("");
    setConfirmandoCancelar(false);
    setLineaACancelar(null);
    cargarDetalle(mesa.numero);
  };

  const cerrarPanel = () => {
    seleccionadaRef.current = null;
    setSeleccionada(null);
    setDetalle(null);
    setErrorPanel("");
    setAviso("");
    setConfirmandoCancelar(false);
    setLineaACancelar(null);
  };

  // Ejecuta una acción del panel y refresca todo (si falla, muestra el motivo)
  const ejecutar = async (accion) => {
    setTrabajando(true);
    setErrorPanel("");
    try {
      await accion();
    } catch (err) {
      setErrorPanel(mensajeDe(err));
    } finally {
      setTrabajando(false);
      setConfirmandoCancelar(false);
      await refrescar();
    }
  };

  const orden = detalle?.orden || null;

  const cambiar = (estado) => ejecutar(() => cambiarEstado(orden.id, estado));

  // Cancela el pedido completo con su motivo (lo ve el administrador). Si falla, el error
  // se muestra dentro de la ventana del motivo.
  const cancelar = async ({ motivo }) => {
    await cancelarPedido(orden.id, motivo);
    // Si esa orden era un cobro a medias, ya no hay nada que reintentar
    if (leerIntento()?.ordenId === orden.id) borrarIntento();
    setAviso("Pedido cancelado. El motivo quedó guardado para el administrador.");
    await refrescar();
  };

  const tomarPedido = () =>
    navigate("/pedido", { state: { mesa: detalle.numero } });

  const agregarProductos = () =>
    navigate("/pedido", {
      state: { mesa: detalle.numero, ordenId: orden.id, codigo: orden.codigo },
    });

  const cobrar = () =>
    navigate("/pago", {
      state: { ordenExistente: { id: orden.id, mesa: detalle.numero } },
    });

  const ocupadas = mesas.filter((m) => m.ocupada).length;
  // El mesero solo toma pedidos: no cobra, ni cambia ni devuelve productos ya pagados
  const mesero = esMesero();

  if (cargando) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin mb-4" />
        <p className="text-sm">Cargando mesas...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Mesas
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {ocupadas} {ocupadas === 1 ? "ocupada" : "ocupadas"} de{" "}
            {mesas.length} · se actualiza cada {INTERVALO_MS / 1000} segundos
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={refrescar}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-600 hover:text-slate-900 hover:border-slate-300 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Actualizar
          </button>
          {!mesero && (
            <button
              onClick={() => navigate("/pedido", { state: { mesa: null } })}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-sm font-bold text-white hover:bg-slate-700 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Venta sin número
            </button>
          )}
        </div>
      </div>

      {mesero && !turnoAbierto && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No hay un turno de caja abierto. Cuando la cajera abra su turno podrás tomar pedidos.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {mesas.map((mesa) => {
          const o = mesa.orden;
          const estilo = situacion(o);
          const minutos = o
            ? Math.max(
                0,
                Math.floor((ahora - new Date(o.fecha_creacion).getTime()) / 60000),
              )
            : 0;

          return (
            <button
              key={mesa.numero}
              onClick={() => abrirPanel(mesa)}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl border-2 p-4 min-h-36 text-center shadow-sm transition-all cursor-pointer ${estilo.caja}`}
            >
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {mesa.nombre}
              </span>
              <span className="text-4xl font-black text-slate-900 leading-none">
                {mesa.numero}
              </span>
              <span className={`text-sm font-bold ${estilo.texto_color}`}>
                {estilo.texto}
              </span>
              {o && (
                <>
                  <span className="text-sm font-semibold text-slate-700">
                    {formatoPesos(o.total)}
                    <span className="font-normal text-slate-500">
                      {" · "}
                      {o.estado_pago === "PAGADA" ? "pagada" : "por cobrar"}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="w-3 h-3" />
                    {tiempoTranscurrido(minutos)}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* PANEL DE LA MESA */}
      {seleccionada !== null && (
        <>
          <div
            className="fixed inset-0 bg-slate-900/40 z-30"
            onClick={cerrarPanel}
          />
          <div className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none">
          <aside className="pointer-events-auto w-full max-w-lg max-h-[90vh] rounded-2xl bg-white shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-xl font-bold text-slate-900">
                  {detalle?.nombre || `Mesa ${seleccionada}`}
                </h3>
                {orden && (
                  <p className="text-xs text-slate-500">{orden.codigo}</p>
                )}
              </div>
              <button
                onClick={cerrarPanel}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {errorPanel && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {errorPanel}
                </div>
              )}
              {aviso && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  {aviso}
                </div>
              )}

              {!detalle ? (
                <div className="flex justify-center py-10 text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              ) : !orden ? (
                <div className="text-center py-10 space-y-4">
                  <p className="text-slate-500">Esta mesa está libre.</p>
                  <button
                    onClick={tomarPedido}
                    disabled={mesero && !turnoAbierto}
                    className="w-full rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    Tomar pedido
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span
                      className={`rounded-full px-3 py-1 ${
                        orden.estado === "LISTA"
                          ? "bg-emerald-100 text-emerald-700"
                          : orden.estado === "ENTREGADA"
                            ? "bg-indigo-100 text-indigo-700"
                            : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {situacion(orden).texto}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 ${
                        orden.estado_pago === "PAGADA"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {orden.estado_pago === "PAGADA" ? "Pagada" : "Sin pagar"}
                    </span>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                      {orden.paga_al_final ? "Cuenta abierta" : "Pagó primero"}
                    </span>
                  </div>

                  {/* RESUMEN POR TANDAS */}
                  <div className="space-y-3">
                    {(() => {
                      const tandas = agruparPorTanda(orden.detalle || []);
                      const notas = leerNotas(orden.id);
                      const quienTomoLocal = leerQuienTomo(orden.id);

                      return tandas.map(([ronda, lineas]) => {
                        // Quien tomó la tanda lo guarda el servidor; el navegador solo sirve
                        // de respaldo para pedidos anteriores
                        const quienTomo =
                          lineas.find((l) => l.tomado_por_nombre)?.tomado_por_nombre ??
                          quienTomoLocal[ronda] ??
                          null;
                        // Las notas ("sin cebolla") las guarda el servidor con cada línea; las que
                        // quedaron en este navegador solo se usan en pedidos anteriores a eso
                        const notasServidor = lineas
                          .filter((l) => Array.isArray(l.sin) && l.sin.length > 0)
                          .map((l) => ({ nombre: l.nombre_producto, sin: l.sin }));
                        const notasTanda =
                          notasServidor.length > 0 ? notasServidor : notas[ronda] || [];
                        return (
                        <div
                          key={ronda}
                          className="rounded-xl border border-slate-200 p-3"
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                              {tandas.length > 1 ? `Tanda ${ronda}` : "Pedido"}
                              {quienTomo && (
                                <span className="font-medium normal-case tracking-normal">
                                  {" · "}
                                  {quienTomo}
                                </span>
                              )}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                imprimirComanda(
                                  armarComanda({
                                    lugar: detalle?.nombre || `Mesa ${seleccionada}`,
                                    codigo: orden.codigo,
                                    tanda: tandas.length > 1 ? ronda : null,
                                    lineas: lineasDeDetalle(lineas, notas[ronda]),
                                    tomo: quienTomo,
                                    reimpresion: true,
                                  }),
                                )
                              }
                              title="Imprimir la comanda de esta tanda"
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Imprimir comanda
                            </button>
                          </div>
                          <ul className="space-y-1 text-sm text-slate-700">
                            {lineas.map((linea) => (
                              <li
                                key={linea.id}
                                className="flex justify-between gap-2"
                              >
                                <span>
                                  <span className="font-semibold text-slate-900">
                                    {linea.cantidad}×
                                  </span>{" "}
                                  {linea.nombre_producto}
                                </span>
                                <span className="flex items-center gap-2 text-slate-500">
                                  {formatoPesos(linea.subtotal)}
                                  {orden.estado_pago === "PAGADA" && !mesero && (
                                    <button
                                      type="button"
                                      onClick={() => setLineaACambiar(linea)}
                                      disabled={trabajando}
                                      title="Cambiar este producto por otro"
                                      aria-label={`Cambiar ${linea.nombre_producto}`}
                                      className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                                    >
                                      <ArrowRightLeft className="h-4 w-4" />
                                    </button>
                                  )}
                                  {!(mesero && orden.estado_pago === "PAGADA") && (
                                  <button
                                    type="button"
                                    onClick={() => setLineaACancelar(linea)}
                                    disabled={trabajando}
                                    title={
                                      orden.estado_pago === "PAGADA"
                                        ? "Devolver este producto (pide aprobación)"
                                        : "Cancelar este producto"
                                    }
                                    aria-label={`Cancelar ${linea.nombre_producto}`}
                                    className="cursor-pointer rounded-md p-1 text-red-500 hover:bg-red-50 disabled:opacity-50"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                          {notasTanda.length > 0 && (
                            <div className="mt-2 border-t border-dashed border-slate-200 pt-2 space-y-0.5">
                              {notasTanda.map((nota, i) => (
                                <p key={i} className="text-xs text-red-600">
                                  {nota.nombre}: {nota.sin.join(", ")}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                        );
                      });
                    })()}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-200 pt-3">
                    <span className="text-slate-500">Total</span>
                    <span className="text-2xl font-bold text-slate-900">
                      {formatoPesos(orden.total)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* ACCIONES */}
            {orden && (
              <div className="border-t border-slate-200 px-5 py-4 space-y-2">
                {(() => {
                  const pagada = orden.estado_pago === "PAGADA";
                  const puedeEntregar =
                    orden.estado !== "ENTREGADA" &&
                    (pagada || orden.paga_al_final);

                  return (
                    <>
                      {orden.estado === "PENDIENTE" && (
                        <button
                          onClick={() => cambiar("LISTA")}
                          disabled={trabajando}
                          className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                        >
                          <Bell className="w-4 h-4" />
                          Marcar lista
                        </button>
                      )}

                      {puedeEntregar && (
                        <button
                          onClick={() => cambiar("ENTREGADA")}
                          disabled={trabajando}
                          className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700 disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Marcar entregada
                        </button>
                      )}

                      {orden.estado !== "ENTREGADA" &&
                        !pagada &&
                        !orden.paga_al_final && (
                          <p className="text-xs text-slate-500 text-center">
                            {mesero
                              ? "Este pedido se paga primero: el cajero lo cobra para poder entregarlo."
                              : "Este pedido se paga primero: cóbralo para poder entregarlo."}
                          </p>
                        )}

                      {orden.estado === "LISTA" && (
                        <button
                          onClick={() => cambiar("PENDIENTE")}
                          disabled={trabajando}
                          className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                        >
                          <Undo2 className="w-4 h-4" />
                          Volver a preparación
                        </button>
                      )}

                      {!pagada && (
                        <div className={mesero ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2"}>
                          <button
                            onClick={agregarProductos}
                            disabled={trabajando || (mesero && !turnoAbierto)}
                            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            Agregar productos
                          </button>
                          {!mesero && (
                            <button
                              onClick={cobrar}
                              disabled={trabajando}
                              className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                            >
                              <Banknote className="w-4 h-4" />
                              Cobrar
                            </button>
                          )}
                        </div>
                      )}

                      {pagada && orden.estado !== "ENTREGADA" && (
                        <p className="text-xs text-slate-500 text-center">
                          Pedido pagado: para pedir algo más, entrégalo y toma
                          un pedido nuevo.
                        </p>
                      )}

                      {!pagada &&
                        (orden.rondas > 1 ? (
                          <p className="text-xs text-slate-500 text-center">
                            Tiene varias tandas: el pedido completo ya no se
                            cancela. Cancela producto por producto con el
                            botón rojo de cada línea.
                          </p>
                        ) : (
                          <button
                            onClick={() => setConfirmandoCancelar(true)}
                            disabled={trabajando}
                            className="w-full flex items-center justify-center gap-2 rounded-xl py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                          >
                            <Ban className="w-4 h-4" />
                            Cancelar pedido
                          </button>
                        ))}
                    </>
                  );
                })()}
              </div>
            )}
          </aside>
          </div>
        </>
      )}

      {confirmandoCancelar && orden && (
        <ModalMotivo
          titulo="Cancelar pedido"
          descripcion={`Vas a cancelar todo el pedido ${orden.codigo}${detalle?.numero ? ` de la mesa ${detalle.numero}` : ""}. No se cobra y la mesa queda libre.`}
          textoBoton="Cancelar pedido"
          placeholder="Por ejemplo: el cliente se fue sin pedir"
          onConfirmar={cancelar}
          onCerrar={() => setConfirmandoCancelar(false)}
        />
      )}

      {lineaACambiar && orden && (
        <ModalCambiarProducto
          orden={orden}
          linea={lineaACambiar}
          onHecho={async (mensaje) => {
            setAviso(mensaje);
            await refrescar();
          }}
          onCerrar={() => setLineaACambiar(null)}
        />
      )}

      {lineaACancelar && orden && (
        <ModalCancelarProducto
          orden={orden}
          linea={lineaACancelar}
          onHecho={async (mensaje) => {
            setAviso(mensaje);
            await refrescar();
          }}
          onCerrar={() => setLineaACancelar(null)}
        />
      )}
    </div>
  );
}

export default Mesas;
