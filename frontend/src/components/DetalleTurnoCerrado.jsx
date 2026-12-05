import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import ResumenCierre from "./ResumenCierre";
import ResumenDeVentas from "./ResumenDeVentas";
import CancelacionesTurno from "./CancelacionesTurno";
import { obtenerComprobantesDeTurno, obtenerGastosDeTurno } from "../API/turnosApi";
import { nombreDeMetodo } from "../utils/metodosPago";
import { obtenerVentasDelTurno } from "../API/facturacionApi";
import { formatoPesos, mensajeDe } from "../utils/formato";

const soloHora = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

// Todo un turno ya cerrado para poder revisarlo de nuevo: pestaña "Cuadre del cierre" (lo que
// se contó, lo que quedó, transferencias y datáfono, más cada comprobante anotado) y pestaña
// "Resumen de ventas" (las facturas de ese turno, con el filtro por método de pago).
//   turno: el turno (con su foto del cierre)
//   ventas / comprobantes / gastos: opcionales; si el que lo usa ya los cargó, se pasan para no pedirlos otra vez
function DetalleTurnoCerrado({ turno, ventas: ventasDadas, comprobantes: comprobantesDados, gastos: gastosDados }) {
  const [pestana, setPestana] = useState("cuadre");
  const [datos, setDatos] = useState({
    ventas: ventasDadas || null,
    comprobantes: comprobantesDados || null,
    gastos: gastosDados || null,
    error: "",
  });

  useEffect(() => {
    if (ventasDadas && comprobantesDados && gastosDados) return undefined;

    let activo = true;
    const carga = setTimeout(() => {
      Promise.all([
        obtenerVentasDelTurno(turno.id),
        obtenerComprobantesDeTurno(turno.id),
        obtenerGastosDeTurno(turno.id),
      ])
        .then(([ventas, comprobantes, gastos]) => activo && setDatos({ ventas, comprobantes, gastos, error: "" }))
        .catch((err) => activo && setDatos((anterior) => ({ ...anterior, error: mensajeDe(err) })));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [turno.id, ventasDadas, comprobantesDados, gastosDados]);

  const { ventas, comprobantes, gastos, error } = datos;

  const botonPestana = (clave, texto) => (
    <button
      type="button"
      onClick={() => setPestana(clave)}
      aria-pressed={pestana === clave}
      className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
        pestana === clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
      }`}
    >
      {texto}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {botonPestana("cuadre", "Cuadre del cierre")}
        {botonPestana("ventas", `Resumen de ventas${ventas ? ` (${ventas.facturas})` : ""}`)}
      </div>

      {pestana === "cuadre" && (
        <div className="space-y-4">
          <ResumenCierre turno={turno} />

          {gastos && gastos.lista.length > 0 && (
            <div className="space-y-2 rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Gastos anotados ({gastos.cantidad}) · {formatoPesos(gastos.total)}
              </p>
              <ul className="divide-y divide-slate-100 text-sm">
                {gastos.lista.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-800">{g.motivo}</span>
                      <span className="block text-xs text-slate-400">
                        {nombreDeMetodo(g.metodo_pago)} · {soloHora(g.creado_en)} · {g.registrado_por}
                      </span>
                    </span>
                    <span className="font-bold tabular-nums text-slate-900">{formatoPesos(g.valor)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ventas && (
            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <p className="font-bold text-slate-900">Cancelaciones y devoluciones del turno</p>
              <CancelacionesTurno
                turnoId={turno.id}
                devoluciones={ventas.devoluciones}
                pendientes={Number(turno.solicitudes_pendientes || 0)}
              />
            </div>
          )}

          {comprobantes && comprobantes.lista.length > 0 && (
            <div className="space-y-2 rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Comprobantes anotados ({comprobantes.cantidad}) · {formatoPesos(comprobantes.total)}
              </p>
              <div className="flex flex-wrap gap-2">
                {comprobantes.lista.map((c) => (
                  <span
                    key={c.id}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-sm"
                  >
                    <span className="font-semibold text-slate-800">{formatoPesos(c.valor)}</span>{" "}
                    <span className="text-xs text-slate-400">{soloHora(c.creado_en)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {pestana === "ventas" && (
        <>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {!ventas && !error && (
            <div className="flex justify-center py-10 text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          )}
          {ventas && <ResumenDeVentas resumen={ventas} guiaDeCuadre />}
        </>
      )}
    </div>
  );
}

export default DetalleTurnoCerrado;
