import { useState, useEffect, useCallback } from "react";
import { Loader2, Wallet } from "lucide-react";
import { obtenerMisTurnos, listarTurnos } from "../API/turnosApi";
import { obtenerMisVentas, obtenerResumenVentas, obtenerVentasDelTurno } from "../API/facturacionApi";
import { listarUsuarios } from "../API/usuariosApi";
import { formatoPesos, mensajeDe } from "../utils/formato";
import DetalleTurnoCerrado from "./DetalleTurnoCerrado";
import ResumenDeVentas from "./ResumenDeVentas";
import DiferenciaCaja from "./DiferenciaCaja";
import Modal from "./admin/Modal";
import SelectorDeRango from "./admin/SelectorDeRango";

const fechaCorta = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

// Un turno que sigue abierto (cualquiera, el actual o el de otro cajero): lo vendido hasta ahora
function DetalleTurnoAbierto({ turno, esAdmin }) {
  const [estado, setEstado] = useState({ ventas: null, error: "" });

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      obtenerVentasDelTurno(turno.id)
        .then((ventas) => activo && setEstado({ ventas, error: "" }))
        .catch((err) => activo && setEstado({ ventas: null, error: mensajeDe(err) }));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [turno.id]);

  if (estado.error) {
    return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{estado.error}</div>;
  }
  if (!estado.ventas) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-800">
        Turno abierto de <b>{turno.usuario_nombre}</b> desde {fechaCorta(turno.abierto_en)}: esto es lo vendido hasta ahora.
        {esAdmin && " Para cerrarlo ve a Administración > Turnos."}
      </p>
      <ResumenDeVentas resumen={estado.ventas} guiaDeCuadre />
    </div>
  );
}

// Consultar turnos y ventas de otros días.
//   Cajero: solo sus propios turnos y lo que él cobró (el servidor lo garantiza: el usuario sale de su sesión).
//   Administrador: los de todos los cajeros, o los de uno en particular.
//   esAdmin: quién consulta. puedeCorregir: hay un turno abierto propio desde el que se pueden pedir correcciones.
function ConsultaDeTurnos({ esAdmin = false, puedeCorregir = false }) {
  const [rango, setRango] = useState(null); // { desde, hasta } de la última consulta
  const [cajeros, setCajeros] = useState([]);
  const [cajeroId, setCajeroId] = useState(""); // "" = todos (solo el administrador lo cambia)
  const [recarga, setRecarga] = useState(0);
  const [estado, setEstado] = useState({ cargando: true, error: "", turnos: [], ventas: null });
  const [verVentas, setVerVentas] = useState(false);
  const [detalle, setDetalle] = useState(null);

  const consultar = useCallback((desde, hasta) => setRango({ desde, hasta }), []);

  // Quién puede elegir cajero: la lista sale del administrador de usuarios (no hace falta para un cajero)
  useEffect(() => {
    if (!esAdmin) return undefined;
    let activo = true;
    const carga = setTimeout(() => {
      listarUsuarios()
        .then((lista) => activo && setCajeros(lista.filter((u) => u.rol !== "MESERO")))
        .catch(() => activo && setCajeros([]));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [esAdmin]);

  // Si se abre o se cierra un turno desde el menú, la lista se actualiza sola
  useEffect(() => {
    const refrescar = () => setRecarga((n) => n + 1);
    window.addEventListener("turno-cambiado", refrescar);
    return () => window.removeEventListener("turno-cambiado", refrescar);
  }, []);

  useEffect(() => {
    if (!rango) return undefined;
    let activo = true;
    const carga = setTimeout(async () => {
      setEstado((a) => ({ ...a, cargando: true, error: "" }));
      try {
        const [turnos, ventas] = esAdmin
          ? await Promise.all([
              listarTurnos({ desde: rango.desde, hasta: rango.hasta, ...(cajeroId ? { usuario_id: cajeroId } : {}) }),
              obtenerResumenVentas(rango.desde, rango.hasta, cajeroId || undefined),
            ])
          : await Promise.all([obtenerMisTurnos(rango.desde, rango.hasta), obtenerMisVentas(rango.desde, rango.hasta)]);
        if (activo) setEstado({ cargando: false, error: "", turnos, ventas });
      } catch (err) {
        if (activo) setEstado({ cargando: false, error: mensajeDe(err), turnos: [], ventas: null });
      }
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [rango, esAdmin, cajeroId, recarga]);

  const { cargando, error, turnos, ventas } = estado;
  const cerrados = turnos.filter((t) => t.estado === "CERRADO");
  const diferencia = cerrados.reduce((suma, t) => suma + Number(t.diferencia || 0), 0);
  const columnas = esAdmin ? 6 : 5;

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-lg font-bold text-slate-900">{esAdmin ? "Turnos y ventas de los cajeros" : "Mis turnos de otros días"}</h3>
        <p className="text-sm text-slate-500">
          {esAdmin
            ? "Elige las fechas y, si quieres, un cajero. Toca un turno para ver su cuadre y todas sus ventas."
            : "Elige las fechas (hasta 31 días) para revisar tus turnos y tus ventas por si algo no cuadra. Solo ves lo tuyo."}
        </p>
      </div>

      <SelectorDeRango onConsultar={consultar} cargando={cargando} inicial="semana" ultimos30 />

      {esAdmin && (
        <label className="block text-sm font-medium text-slate-700">
          Cajero
          <select
            value={cajeroId}
            onChange={(e) => setCajeroId(e.target.value)}
            className="mt-1 block w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Todos</option>
            {cajeros.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre} {u.apellido}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {cargando && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {!cargando && !error && ventas && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Turnos</p>
              <p className="mt-1 text-2xl font-black">{turnos.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Vendido</p>
              <p className="mt-1 text-2xl font-black">{formatoPesos(ventas.total)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Facturas</p>
              <p className="mt-1 text-2xl font-black">{ventas.facturas}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Diferencia de caja</p>
              <div className="mt-1">
                <DiferenciaCaja diferencia={diferencia} />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {esAdmin && <th className="px-4 py-3">Cajero</th>}
                  <th className="px-4 py-3">Abierto</th>
                  <th className="px-4 py-3">Cerrado</th>
                  <th className="px-4 py-3 text-right">Vendido</th>
                  <th className="px-4 py-3 text-right">Quedó en caja</th>
                  <th className="px-4 py-3 text-right">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {turnos.length === 0 && (
                  <tr>
                    <td colSpan={columnas} className="px-4 py-10 text-center text-slate-400">
                      <Wallet className="mx-auto mb-2 h-8 w-8 opacity-30" />
                      No hay turnos en estas fechas
                    </td>
                  </tr>
                )}
                {turnos.map((t) => (
                  <tr key={t.id} onClick={() => setDetalle(t)} className="cursor-pointer hover:bg-slate-50">
                    {esAdmin && <td className="px-4 py-3 font-semibold">{t.usuario_nombre}</td>}
                    <td className="px-4 py-3">{fechaCorta(t.abierto_en)}</td>
                    <td className="px-4 py-3 text-slate-600">{t.cerrado_en ? fechaCorta(t.cerrado_en) : "—"}</td>
                    <td className="px-4 py-3 text-right">{t.estado === "CERRADO" ? formatoPesos(t.total_ventas || 0) : "—"}</td>
                    <td className="px-4 py-3 text-right">
                      {t.estado === "CERRADO" && t.efectivo_deja !== null ? formatoPesos(t.efectivo_deja) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {t.estado === "CERRADO" ? (
                        <DiferenciaCaja diferencia={t.diferencia || 0} />
                      ) : (
                        <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-700">
                          Abierto
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setVerVentas((v) => !v)}
              aria-expanded={verVentas}
              className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900"
            >
              {verVentas ? "Ocultar" : "Ver"} todas las ventas de estas fechas ({ventas.facturas})
            </button>
            {verVentas && (
              <ResumenDeVentas
                resumen={ventas}
                verSubtotal={esAdmin}
                puedeSolicitar={!esAdmin && puedeCorregir}
                onCambio={() => setRecarga((n) => n + 1)}
              />
            )}
          </div>
        </>
      )}

      {detalle && (
        <Modal
          titulo={esAdmin ? `Turno de ${detalle.usuario_nombre}` : `Turno del ${fechaCorta(detalle.abierto_en)}`}
          ancho="max-w-4xl"
          onCerrar={() => setDetalle(null)}
        >
          {detalle.estado === "CERRADO" ? (
            <DetalleTurnoCerrado turno={detalle} />
          ) : (
            <DetalleTurnoAbierto turno={detalle} esAdmin={esAdmin} />
          )}
        </Modal>
      )}
    </section>
  );
}

export default ConsultaDeTurnos;
