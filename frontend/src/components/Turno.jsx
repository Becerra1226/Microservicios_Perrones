import { useState, useEffect, useCallback } from "react";
import { Loader2, Banknote, CreditCard, Smartphone, Receipt, RefreshCw, Wallet } from "lucide-react";
import {
  obtenerTurnoActual,
  obtenerCuadre,
  obtenerMisTurnos,
  abrirTurno,
  cerrarTurno,
} from "../API/turnosApi";
import { obtenerMisVentas } from "../API/facturacionApi";
import { formatoPesos, mensajeDe } from "../utils/formato";
import { conteoParaEnviar, totalConteo } from "../utils/denominaciones";
import PanelDenominaciones from "./PanelDenominaciones";
import FormularioCierre from "./FormularioCierre";
import ResumenCierre from "./ResumenCierre";
import DiferenciaCaja from "./DiferenciaCaja";
import Modal from "./admin/Modal";

const METODOS = [
  { clave: "EFECTIVO", nombre: "Efectivo", icono: Banknote },
  { clave: "TARJETA", nombre: "Tarjeta", icono: CreditCard },
  { clave: "TRANSFERENCIA", nombre: "Transferencia", icono: Smartphone },
];

const fechaCorta = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

// Totales por método y lista de facturas de un resumen de ventas
function VentasDe({ resumen }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Facturas</p>
          <p className="mt-1 text-2xl font-black">{resumen.facturas}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Propinas</p>
          <p className="mt-1 text-2xl font-black">{formatoPesos(resumen.propinas)}</p>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-900 bg-slate-900 p-4 text-white">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-300">Total cobrado</p>
          <p className="mt-1 text-2xl font-black">{formatoPesos(resumen.total)}</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {METODOS.map(({ clave, nombre, icono: Icono }) => (
          <div key={clave} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Icono className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-slate-500">{nombre}</p>
              <p className="text-lg font-bold text-slate-900">
                {formatoPesos(resumen.por_metodo[clave].total)}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Factura</th>
              <th className="px-4 py-3">Hora</th>
              <th className="px-4 py-3 text-right">Propina</th>
              <th className="px-4 py-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {resumen.lista.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-400">
                  <Receipt className="mx-auto mb-2 h-8 w-8 opacity-30" />
                  Todavía no hay facturas
                </td>
              </tr>
            )}
            {resumen.lista.map((f) => (
              <tr key={f.id}>
                <td className="px-4 py-3 font-semibold">{f.codigo}</td>
                <td className="px-4 py-3 text-slate-600">{fechaCorta(f.fecha_facturacion)}</td>
                <td className="px-4 py-3 text-right">{formatoPesos(f.propina)}</td>
                <td className="px-4 py-3 text-right font-bold">{formatoPesos(f.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Tarjeta para abrir el turno: base contada por billetes y monedas, o escrita directo
function AbrirTurno({ onAbierto }) {
  const [modo, setModo] = useState("contar");
  const [conteo, setConteo] = useState({});
  const [valor, setValor] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const base = modo === "contar" ? totalConteo(conteo) : Number(valor || 0);

  const abrir = async () => {
    setOcupado(true);
    setError("");
    try {
      const cuerpo =
        modo === "contar"
          ? { conteo: conteoParaEnviar(conteo) }
          : { base_efectivo: Number(valor || 0) };
      await abrirTurno(cuerpo);
      onAbierto();
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  const claseModo = (activo) =>
    `cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium ${
      activo ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
    }`;

  return (
    <div className="mx-auto max-w-3xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
      <div className="text-center">
        <Wallet className="mx-auto h-10 w-10 text-slate-400" />
        <h3 className="mt-2 text-xl font-bold text-slate-900">No tienes un turno abierto</h3>
        <p className="mt-1 text-sm text-slate-500">
          Cuenta el efectivo con que empiezas (la base). Sin turno abierto no se puede cobrar.
        </p>
      </div>

      <div className="flex justify-center gap-2">
        <button type="button" onClick={() => setModo("contar")} className={claseModo(modo === "contar")}>
          Contar billetes y monedas
        </button>
        <button type="button" onClick={() => setModo("valor")} className={claseModo(modo === "valor")}>
          Escribir el valor
        </button>
      </div>

      {modo === "contar" ? (
        <PanelDenominaciones conteo={conteo} onChange={setConteo} deshabilitado={ocupado} />
      ) : (
        <label className="mx-auto block max-w-xs text-sm font-medium text-slate-700">
          Base de efectivo ($)
          <input
            type="text"
            inputMode="numeric"
            value={valor}
            onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
            placeholder="0"
            disabled={ocupado}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
          />
        </label>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <button
        onClick={abrir}
        disabled={ocupado}
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700 disabled:opacity-60"
      >
        {ocupado && <Loader2 className="h-5 w-5 animate-spin" />}
        Abrir turno con base de {formatoPesos(base)}
      </button>
    </div>
  );
}

function Turno() {
  const [estado, setEstado] = useState({
    cargando: true,
    error: "",
    turno: null,
    cuadre: null,
    hoy: null,
    historial: [],
  });
  const [vista, setVista] = useState("turno"); // "turno" | "hoy"
  const [cerrando, setCerrando] = useState(false);
  const [cierre, setCierre] = useState({ ocupado: false, error: "" });
  const [turnoCerrado, setTurnoCerrado] = useState(null);
  const [detalle, setDetalle] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const turno = await obtenerTurnoActual();
      const [cuadre, hoy, historial] = await Promise.all([
        turno ? obtenerCuadre() : null,
        obtenerMisVentas(),
        obtenerMisTurnos(),
      ]);
      setEstado({ cargando: false, error: "", turno, cuadre, hoy, historial });
    } catch (err) {
      setEstado((anterior) => ({ ...anterior, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(cargar, 0);
    return () => clearTimeout(primeraCarga);
  }, [cargar]);

  const confirmarCierre = async (cuerpo) => {
    setCierre({ ocupado: true, error: "" });
    try {
      const cerrado = await cerrarTurno(cuerpo);
      setCerrando(false);
      setTurnoCerrado(cerrado);
      setCierre({ ocupado: false, error: "" });
      cargar();
    } catch (err) {
      setCierre({ ocupado: false, error: mensajeDe(err) });
    }
  };

  const { cargando, error, turno, cuadre, hoy, historial } = estado;

  if (cargando) {
    return (
      <div className="flex justify-center py-24 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const cerrados = historial.filter((t) => t.estado === "CERRADO");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <Wallet className="h-6 w-6" />
            Mi turno
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Abre y cierra tu caja y consulta lo que has vendido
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
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!turno && <AbrirTurno onAbierto={cargar} />}

      {turno && cuadre && (
        <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 font-bold text-emerald-800">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Turno abierto desde {fechaCorta(turno.abierto_en)}
              </p>
              <p className="text-sm text-slate-600">
                Base de apertura {formatoPesos(turno.base_efectivo)} · Efectivo esperado en caja{" "}
                <span className="font-bold text-slate-900">
                  {formatoPesos(cuadre.esperado_con_base)}
                </span>
              </p>
            </div>
            <button
              onClick={() => {
                setCierre({ ocupado: false, error: "" });
                setCerrando(true);
              }}
              className="cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700"
            >
              Cerrar turno
            </button>
          </div>
        </div>
      )}

      {(turno || hoy) && (
        <section className="space-y-4">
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
            <VentasDe resumen={cuadre.resumen} />
          ) : (
            hoy && <VentasDe resumen={hoy} />
          )}
        </section>
      )}

      {cerrados.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold text-slate-900">Mis turnos recientes</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Abierto</th>
                  <th className="px-4 py-3 text-right">Vendido</th>
                  <th className="px-4 py-3 text-right">Contado</th>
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
                    <td className="px-4 py-3 text-right">{formatoPesos(t.efectivo_contado || 0)}</td>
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

      {cerrando && turno && cuadre && (
        <Modal
          titulo="Cerrar turno"
          ancho="max-w-3xl"
          ocupado={cierre.ocupado}
          onCerrar={() => setCerrando(false)}
        >
          <FormularioCierre
            turno={turno}
            ventasEfectivo={cuadre.resumen.por_metodo.EFECTIVO.total}
            ocupado={cierre.ocupado}
            error={cierre.error}
            onConfirmar={confirmarCierre}
            onCancelar={() => setCerrando(false)}
          />
        </Modal>
      )}

      {turnoCerrado && (
        <Modal titulo="Turno cerrado" onCerrar={() => setTurnoCerrado(null)}>
          <ResumenCierre turno={turnoCerrado} />
        </Modal>
      )}

      {detalle && (
        <Modal titulo="Detalle del turno" onCerrar={() => setDetalle(null)}>
          <ResumenCierre turno={detalle} />
        </Modal>
      )}
    </div>
  );
}

export default Turno;
