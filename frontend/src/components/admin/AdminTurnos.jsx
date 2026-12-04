import { useState, useEffect, useCallback } from "react";
import { Loader2, Wallet } from "lucide-react";
import {
  listarTurnos,
  cerrarTurnoComoAdmin,
  obtenerComprobantesDeTurno,
} from "../../API/turnosApi";
import { obtenerVentasDelTurno } from "../../API/facturacionApi";
import { formatoPesos, mensajeDe, fechaLocal } from "../../utils/formato";
import Modal from "./Modal";
import FormularioCierre from "../FormularioCierre";
import ResumenCierre from "../ResumenCierre";
import DiferenciaCaja from "../DiferenciaCaja";

const fechaCorta = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

// Detalle de un turno. Si está cerrado muestra su foto final; si sigue abierto muestra
// lo vendido hasta ahora y deja cerrarlo (por ejemplo, si el cajero se fue sin cerrar).
function DetalleTurno({ turno, onCerrado }) {
  const [ventas, setVentas] = useState(null);
  const [comprobantes, setComprobantes] = useState(null);
  const [error, setError] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const [cierre, setCierre] = useState({ ocupado: false, error: "" });

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      Promise.all([obtenerVentasDelTurno(turno.id), obtenerComprobantesDeTurno(turno.id)])
        .then(([datos, anotados]) => {
          if (!activo) return;
          setVentas(datos);
          setComprobantes(anotados);
        })
        .catch((err) => activo && setError(mensajeDe(err)));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [turno.id]);

  const confirmarCierre = async (cuerpo) => {
    setCierre({ ocupado: true, error: "" });
    try {
      await cerrarTurnoComoAdmin(turno.id, cuerpo);
      onCerrado();
    } catch (err) {
      setCierre({ ocupado: false, error: mensajeDe(err) });
    }
  };

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!ventas || !comprobantes) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (cerrando) {
    return (
      <FormularioCierre
        turno={turno}
        ventasEfectivo={ventas.por_metodo.EFECTIVO.total}
        transferenciasCobradas={ventas.por_metodo.TRANSFERENCIA.total}
        comprobantes={comprobantes}
        ocupado={cierre.ocupado}
        error={cierre.error}
        onConfirmar={confirmarCierre}
        onCancelar={() => setCerrando(false)}
      />
    );
  }

  return (
    <div className="space-y-4">
      {turno.estado === "CERRADO" ? (
        <ResumenCierre turno={turno} />
      ) : (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm">
          <p className="font-bold text-emerald-800">
            Turno abierto de {turno.usuario_nombre} desde {fechaCorta(turno.abierto_en)}
          </p>
          <p className="text-slate-600">
            Base {formatoPesos(turno.base_efectivo)} · Vendido hasta ahora{" "}
            <span className="font-bold text-slate-900">{formatoPesos(ventas.total)}</span> (efectivo{" "}
            {formatoPesos(ventas.por_metodo.EFECTIVO.total)}, tarjeta{" "}
            {formatoPesos(ventas.por_metodo.TARJETA.total)}, transferencia{" "}
            {formatoPesos(ventas.por_metodo.TRANSFERENCIA.total)}). Comprobantes anotados{" "}
            {formatoPesos(comprobantes.total)} ({comprobantes.cantidad}).
          </p>
          <button
            onClick={() => setCerrando(true)}
            className="cursor-pointer rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-700"
          >
            Cerrar este turno
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Factura</th>
              <th className="px-4 py-2">Hora</th>
              <th className="px-4 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ventas.lista.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-slate-400">
                  Sin facturas en este turno
                </td>
              </tr>
            )}
            {ventas.lista.map((f) => (
              <tr key={f.id}>
                <td className="px-4 py-2 font-semibold">{f.codigo}</td>
                <td className="px-4 py-2 text-slate-600">{fechaCorta(f.fecha_facturacion)}</td>
                <td className="px-4 py-2 text-right font-bold">{formatoPesos(f.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminTurnos() {
  const [desde, setDesde] = useState(() => fechaLocal(6));
  const [hasta, setHasta] = useState(() => fechaLocal());
  const [estadoFiltro, setEstadoFiltro] = useState("");
  const [turnos, setTurnos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [seleccionado, setSeleccionado] = useState(null);

  const consultar = useCallback(async (d, h, e) => {
    setCargando(true);
    setError("");
    try {
      setTurnos(await listarTurnos({ desde: d, hasta: h, estado: e || undefined }));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(() => consultar(fechaLocal(6), fechaLocal(), ""), 0);
    return () => clearTimeout(primeraCarga);
  }, [consultar]);

  const cerrados = turnos.filter((t) => t.estado === "CERRADO");
  const vendido = cerrados.reduce((suma, t) => suma + Number(t.total_ventas || 0), 0);
  const diferencia = cerrados.reduce((suma, t) => suma + Number(t.diferencia || 0), 0);
  const abiertos = turnos.length - cerrados.length;

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          consultar(desde, hasta, estadoFiltro);
        }}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
      >
        <label className="block text-sm font-medium text-slate-700">
          Desde
          <input
            type="date"
            value={desde}
            max={hasta}
            onChange={(e) => setDesde(e.target.value)}
            required
            className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Hasta
          <input
            type="date"
            value={hasta}
            min={desde}
            onChange={(e) => setHasta(e.target.value)}
            required
            className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Estado
          <select
            value={estadoFiltro}
            onChange={(e) => setEstadoFiltro(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Todos</option>
            <option value="ABIERTO">Abiertos</option>
            <option value="CERRADO">Cerrados</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={cargando}
          className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60"
        >
          Consultar
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {cargando && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {!cargando && !error && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Turnos</p>
              <p className="mt-1 text-2xl font-black">{turnos.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Abiertos ahora</p>
              <p className="mt-1 text-2xl font-black">{abiertos}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Vendido (cerrados)</p>
              <p className="mt-1 text-2xl font-black">{formatoPesos(vendido)}</p>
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
                  <th className="px-4 py-3">Cajero</th>
                  <th className="px-4 py-3">Abierto</th>
                  <th className="px-4 py-3">Cerrado</th>
                  <th className="px-4 py-3 text-right">Base</th>
                  <th className="px-4 py-3 text-right">Vendido</th>
                  <th className="px-4 py-3 text-right">Contado</th>
                  <th className="px-4 py-3 text-right">Dejó en caja</th>
                  <th className="px-4 py-3 text-right">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {turnos.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      <Wallet className="mx-auto mb-2 h-8 w-8 opacity-30" />
                      No hay turnos en este rango
                    </td>
                  </tr>
                )}
                {turnos.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSeleccionado(t)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-semibold">{t.usuario_nombre}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {fechaCorta(t.abierto_en)}
                      {t.diferencia_apertura !== null && t.diferencia_apertura !== 0 && (
                        <span
                          className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-700"
                          title={t.nota_apertura || "Abrió con una base distinta a la que quedó"}
                        >
                          base distinta
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {t.cerrado_en ? fechaCorta(t.cerrado_en) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">{formatoPesos(t.base_efectivo)}</td>
                    <td className="px-4 py-3 text-right">
                      {t.estado === "CERRADO" ? formatoPesos(t.total_ventas || 0) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {t.estado === "CERRADO" ? formatoPesos(t.efectivo_contado || 0) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {t.estado === "CERRADO" && t.efectivo_deja !== null
                        ? formatoPesos(t.efectivo_deja)
                        : "—"}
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
        </>
      )}

      {seleccionado && (
        <Modal
          titulo={`Turno de ${seleccionado.usuario_nombre}`}
          ancho="max-w-3xl"
          onCerrar={() => setSeleccionado(null)}
        >
          <DetalleTurno
            turno={seleccionado}
            onCerrado={() => {
              setSeleccionado(null);
              consultar(desde, hasta, estadoFiltro);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

export default AdminTurnos;
