import { useState, useEffect, useCallback } from "react";
import { Loader2, Receipt, RefreshCw } from "lucide-react";
import GastosTurno from "./GastosTurno";
import MovimientosEfectivo from "./MovimientosEfectivo";
import { obtenerGastos, obtenerMovimientosEfectivo } from "../API/turnosApi";
import { useTurno } from "../context/TurnoContext";
import { METODOS_PAGO } from "../utils/metodosPago";
import { formatoPesos, mensajeDe } from "../utils/formato";

// Gastos y efectivo del turno: cuando sale un imprevisto y toca sacar dinero de la caja (o pagar con tarjeta o
// transferencia), se apunta aquí en el momento. Al cerrar el turno aparecen con su motivo, su valor y su
// método, y los de efectivo ya vienen descontados de lo que debe haber en la caja. Debajo se anotan los retiros
// e ingresos de efectivo (por ejemplo, el jefe saca plata de la caja), que también mueven lo que debe haber.
function Gastos() {
  const { turno, cargando: cargandoTurno, abrirDialogoAbrir } = useTurno();
  const [estado, setEstado] = useState({ cargando: true, error: "", gastos: null, movimientos: null });

  const cargar = useCallback(async () => {
    try {
      const [gastos, movimientos] = await Promise.all([obtenerGastos(), obtenerMovimientosEfectivo()]);
      setEstado({ cargando: false, error: "", gastos, movimientos });
    } catch (err) {
      setEstado((anterior) => ({ ...anterior, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  const hayTurno = Boolean(turno);
  useEffect(() => {
    if (!hayTurno) return undefined;
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [hayTurno, cargar]);

  if (cargandoTurno || (hayTurno && estado.cargando)) {
    return (
      <div className="flex justify-center py-24 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!hayTurno) {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <Receipt className="mx-auto h-12 w-12 text-slate-300" />
        <div>
          <h3 className="text-xl font-bold text-slate-900">No tienes un turno abierto</h3>
          <p className="mt-1 text-sm text-slate-500">Los gastos se anotan dentro de un turno. Ábrelo para empezar.</p>
        </div>
        <button
          onClick={abrirDialogoAbrir}
          className="w-full cursor-pointer rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700"
        >
          Abrir turno
        </button>
      </div>
    );
  }

  const { error, gastos, movimientos } = estado;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <Receipt className="h-6 w-6" />
            Gastos y efectivo del turno
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Anota aquí lo que sale de la caja por imprevistos y los retiros o ingresos de efectivo. Al cerrar el turno ya estarán listos.
          </p>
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
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {gastos && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {METODOS_PAGO.map((m) => (
              <div key={m.clave} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-500">{m.nombre}</p>
                <p className="mt-1 text-xl font-black text-slate-900">{formatoPesos(gastos.por_metodo[m.clave].total)}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {gastos.por_metodo[m.clave].cantidad} gasto{gastos.por_metodo[m.clave].cantidad === 1 ? "" : "s"}
                  {m.clave === "EFECTIVO" ? " · baja el efectivo de la caja" : " · solo queda anotado"}
                </p>
              </div>
            ))}
          </div>

          <GastosTurno gastos={gastos} onCambio={(nuevos) => setEstado((a) => ({ ...a, error: "", gastos: nuevos }))} />

          {movimientos && (
            <section className="space-y-3 border-t border-slate-200 pt-6">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Retiros e ingresos de efectivo</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Plata que sale de la caja (un retiro, por ejemplo del jefe) o que entra a ella (un ingreso, por ejemplo un
                  aporte para dar cambio). Siempre con su motivo. Cambian lo que debe haber en la caja, pero no cuentan como
                  gasto ni como venta.
                </p>
              </div>
              <MovimientosEfectivo
                movimientos={movimientos}
                onCambio={(nuevos) => setEstado((a) => ({ ...a, error: "", movimientos: nuevos }))}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default Gastos;
