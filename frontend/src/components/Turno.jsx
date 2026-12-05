import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { Loader2, Banknote, CreditCard, Smartphone, RefreshCw, Wallet, Receipt, Save } from "lucide-react";
import { obtenerTurnoActual, obtenerCuadre, obtenerMisTurnos } from "../API/turnosApi";
import { obtenerMisVentas, listarSolicitudes, obtenerPorEntregar } from "../API/facturacionApi";
import { formatoPesos, mensajeDe } from "../utils/formato";
import { useTurno } from "../context/TurnoContext";
import DetalleTurnoCerrado from "./DetalleTurnoCerrado";
import ResumenDeVentas from "./ResumenDeVentas";
import MisSolicitudes from "./MisSolicitudes";
import CancelacionesTurno from "./CancelacionesTurno";
import DiferenciaCaja from "./DiferenciaCaja";
import Modal from "./admin/Modal";

const horaCorta = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

const fechaCorta = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function Turno() {
  const { abrirDialogoAbrir, abrirDialogoCerrar } = useTurno();
  const [estado, setEstado] = useState({
    cargando: true,
    error: "",
    turno: null,
    cuadre: null,
    hoy: null,
    historial: [],
    solicitudes: [],
  });
  const [aviso, setAviso] = useState("");
  const [vista, setVista] = useState("turno"); // "turno" | "hoy"
  const [detalle, setDetalle] = useState(null);
  const [verCancelaciones, setVerCancelaciones] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const turno = await obtenerTurnoActual();
      const [cuadre, hoy, historial, propias, porEntregar] = await Promise.all([
        turno ? obtenerCuadre() : null,
        obtenerMisVentas(),
        obtenerMisTurnos(),
        listarSolicitudes(),
        obtenerPorEntregar(),
      ]);
      // Las devoluciones por entregar que pidió otro cajero también se muestran: el dinero está
      // apartado en la caja y las entrega quien tenga turno abierto
      const ids = new Set(propias.map((s) => s.id));
      const deOtros = porEntregar.lista.filter((s) => !ids.has(s.id)).map((s) => ({ ...s, deOtro: true }));
      const solicitudes = [...propias, ...deOtros];
      setEstado({ cargando: false, error: "", turno, cuadre, hoy, historial, solicitudes });
    } catch (err) {
      setEstado((anterior) => ({ ...anterior, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(cargar, 0);
    // Si se abre o se cierra el turno desde el menú, esta pantalla se actualiza sola
    window.addEventListener("turno-cambiado", cargar);
    return () => {
      clearTimeout(primeraCarga);
      window.removeEventListener("turno-cambiado", cargar);
    };
  }, [cargar]);

  const { cargando, error, turno, cuadre, hoy, historial, solicitudes } = estado;

  if (cargando) {
    return (
      <div className="flex justify-center py-24 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const cerrados = historial.filter((t) => t.estado === "CERRADO");
  const porMetodo = cuadre?.resumen.por_metodo;
  const devueltoEn = (metodo) => cuadre?.resumen.devoluciones?.por_metodo?.[metodo]?.total || 0;
  const mostrarAviso = (mensaje) => {
    setAviso(mensaje);
    cargar();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <Wallet className="h-6 w-6" />
            Mi turno
          </h2>
          <p className="mt-1 text-sm text-slate-500">Tu caja y lo que has vendido</p>
        </div>
        <button
          onClick={cargar}
          className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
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

      {!turno && (
        <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <Wallet className="mx-auto h-12 w-12 text-slate-300" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">No tienes un turno abierto</h3>
            <p className="mt-1 text-sm text-slate-500">Ábrelo para poder cobrar.</p>
          </div>
          <button
            onClick={abrirDialogoAbrir}
            className="w-full cursor-pointer rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700"
          >
            Abrir turno
          </button>
        </div>
      )}

      {turno && cuadre && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-5 py-4">
            <p className="flex items-center gap-2 font-bold text-emerald-800">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              Turno abierto desde {fechaCorta(turno.abierto_en)}
            </p>
            <button
              onClick={abrirDialogoCerrar}
              className="cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700"
            >
              Cerrar turno
            </button>
          </div>

          {turno.borrador_guardado_en && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-5 py-3">
              <p className="flex items-center gap-2 text-sm text-sky-900">
                <Save className="h-4 w-4 shrink-0" />
                Tienes un cierre empezado (guardado a las {horaCorta(turno.borrador_guardado_en)}); lo que contaste se conserva.
              </p>
              <button
                onClick={abrirDialogoCerrar}
                className="cursor-pointer rounded-lg bg-sky-700 px-4 py-2 text-sm font-bold text-white hover:bg-sky-800"
              >
                Continuar el cierre
              </button>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <Banknote className="h-4 w-4" /> Efectivo que debe haber en caja
              </p>
              <p className="mt-1 text-2xl font-black text-slate-900">
                {formatoPesos(cuadre.esperado_con_base)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Base {formatoPesos(turno.base_efectivo)} + vendido en efectivo{" "}
                {formatoPesos(porMetodo.EFECTIVO.total)}
                {devueltoEn("EFECTIVO") > 0 && <> − devuelto {formatoPesos(devueltoEn("EFECTIVO"))}</>}
                {cuadre.gastos.por_metodo.EFECTIVO.total > 0 && (
                  <> − gastos {formatoPesos(cuadre.gastos.por_metodo.EFECTIVO.total)}</>
                )}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <Smartphone className="h-4 w-4" /> Transferencias cobradas
              </p>
              <p className="mt-1 text-2xl font-black text-slate-900">
                {formatoPesos(porMetodo.TRANSFERENCIA.total)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {porMetodo.TRANSFERENCIA.pagos}{" "}
                {porMetodo.TRANSFERENCIA.pagos === 1 ? "transferencia" : "transferencias"}. Los
                comprobantes se anotan al cerrar el turno.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <CreditCard className="h-4 w-4" /> Tarjeta
              </p>
              <p className="mt-1 text-2xl font-black text-slate-900">
                {formatoPesos(porMetodo.TARJETA.total)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {porMetodo.TARJETA.pagos} pago{porMetodo.TARJETA.pagos === 1 ? "" : "s"}
                {devueltoEn("TARJETA") > 0 && (
                  <> · devuelto {formatoPesos(devueltoEn("TARJETA"))}: el datáfono debe marcar {formatoPesos(porMetodo.TARJETA.total - devueltoEn("TARJETA"))}</>
                )}
              </p>
            </div>
          </div>
        </>
      )}

      {turno && cuadre && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <p className="flex items-center gap-2 text-slate-600">
            <Receipt className="h-4 w-4" />
            Gastos de este turno:{" "}
            <span className="font-bold text-slate-900">{formatoPesos(cuadre.gastos.total)}</span> ({cuadre.gastos.cantidad})
            {cuadre.por_entregar.cantidad > 0 && (
              <span className="text-sky-800">
                · {formatoPesos(cuadre.por_entregar.total)} apartados en la caja para devoluciones por entregar
              </span>
            )}
          </p>
          <Link to="/gastos" className="font-semibold text-slate-700 underline hover:text-slate-900">
            Anotar un gasto
          </Link>
        </div>
      )}

      {(turno || hoy) && (
        <section className="space-y-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Resumen de ventas</h3>
            <p className="text-sm text-slate-500">
              Toca un método de pago para ver solo esas ventas y encontrar dónde está un error.
            </p>
          </div>
          <div className="flex gap-2">
            {turno && (
              <button
                onClick={() => setVista("turno")}
                className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
                  vista === "turno" ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                Ventas de este turno
              </button>
            )}
            <button
              onClick={() => setVista("hoy")}
              className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
                vista === "hoy" || !turno
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              Mis ventas de hoy
            </button>
          </div>

          {turno && cuadre && vista === "turno" ? (
            <ResumenDeVentas key="turno" resumen={cuadre.resumen} guiaDeCuadre puedeSolicitar onCambio={cargar} />
          ) : (
            hoy && <ResumenDeVentas key="hoy" resumen={hoy} puedeSolicitar={Boolean(turno)} onCambio={cargar} />
          )}
        </section>
      )}

      {turno && (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setVerCancelaciones((v) => !v)}
            aria-expanded={verCancelaciones}
            className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900"
          >
            {verCancelaciones ? "Ocultar" : "Ver"} lo que se canceló en este turno
          </button>
          {verCancelaciones && <CancelacionesTurno turnoId="actual" />}
        </section>
      )}

      <MisSolicitudes solicitudes={solicitudes} puedeDevolver={Boolean(turno)} onCambio={mostrarAviso} />

      {cerrados.length > 0 && (
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Mis turnos recientes</h3>
            <p className="text-sm text-slate-500">
              Toca un turno para ver su cuadre y todas sus ventas, por si algo no cuadra.
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Abierto</th>
                  <th className="px-4 py-3 text-right">Vendido</th>
                  <th className="px-4 py-3 text-right">Quedó en caja</th>
                  <th className="px-4 py-3 text-right">Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cerrados.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setDetalle(t)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">{fechaCorta(t.abierto_en)}</td>
                    <td className="px-4 py-3 text-right">{formatoPesos(t.total_ventas || 0)}</td>
                    <td className="px-4 py-3 text-right">
                      {t.efectivo_deja === null ? "—" : formatoPesos(t.efectivo_deja)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <DiferenciaCaja diferencia={t.diferencia || 0} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {detalle && (
        <Modal
          titulo={`Turno del ${fechaCorta(detalle.abierto_en)}`}
          ancho="max-w-4xl"
          onCerrar={() => setDetalle(null)}
        >
          <DetalleTurnoCerrado turno={detalle} />
        </Modal>
      )}
    </div>
  );
}

export default Turno;
