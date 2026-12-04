import { useState, useEffect, useCallback } from "react";
import {
  Loader2,
  Banknote,
  CreditCard,
  Smartphone,
  Receipt,
  RefreshCw,
  Wallet,
  X,
} from "lucide-react";
import {
  obtenerTurnoActual,
  obtenerCuadre,
  obtenerMisTurnos,
  agregarComprobante,
  borrarComprobante,
} from "../API/turnosApi";
import { obtenerMisVentas } from "../API/facturacionApi";
import { formatoPesos, mensajeDe } from "../utils/formato";
import { TEXTOS_COMPROBANTES } from "../utils/comprobantes";
import { useTurno } from "../context/TurnoContext";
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

const soloHora = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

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

// Anotar el valor de cada transferencia (la foto del comprobante queda en el celular del
// cajero) y ver cuánto suma contra lo cobrado por transferencia.
function Comprobantes({ comprobantes, cobrado, onCambio }) {
  const [valor, setValor] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const agregar = async (e) => {
    e.preventDefault();
    if (!valor || Number(valor) <= 0) return;
    setOcupado(true);
    setError("");
    try {
      onCambio(await agregarComprobante(Number(valor)));
      setValor("");
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async (id) => {
    setOcupado(true);
    setError("");
    try {
      onCambio(await borrarComprobante(id));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900">Comprobantes de transferencia</h3>
          <p className="text-sm text-slate-500">
            Anota el valor de cada transferencia que recibas y se va sumando.
          </p>
        </div>
        <DiferenciaCaja
          diferencia={comprobantes.total - cobrado}
          textos={TEXTOS_COMPROBANTES}
        />
      </div>

      <form onSubmit={agregar} className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          value={valor}
          onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
          placeholder="Valor de la transferencia"
          disabled={ocupado}
          aria-label="Valor de la transferencia"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
        />
        <button
          type="submit"
          disabled={ocupado || !valor}
          className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Agregar
        </button>
      </form>
      {valor && (
        <p className="-mt-2 text-sm text-slate-400">= {formatoPesos(Number(valor))}</p>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {comprobantes.lista.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {comprobantes.lista.map((c) => (
            <span
              key={c.id}
              className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 text-sm"
            >
              <span className="font-semibold text-slate-800">{formatoPesos(c.valor)}</span>
              <span className="text-xs text-slate-400">{soloHora(c.creado_en)}</span>
              <button
                type="button"
                onClick={() => quitar(c.id)}
                disabled={ocupado}
                aria-label={`Quitar comprobante de ${c.valor}`}
                className="cursor-pointer rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      <p className="flex justify-between border-t border-slate-100 pt-3 text-sm">
        <span className="text-slate-500">
          Anotados ({comprobantes.cantidad}) <span className="text-slate-300">·</span> Cobrado por transferencia
        </span>
        <span className="font-bold tabular-nums text-slate-900">
          {formatoPesos(comprobantes.total)} <span className="text-slate-300">/</span> {formatoPesos(cobrado)}
        </span>
      </p>
    </div>
  );
}

function Turno() {
  const { abrirDialogoAbrir, abrirDialogoCerrar } = useTurno();
  const [estado, setEstado] = useState({
    cargando: true,
    error: "",
    turno: null,
    cuadre: null,
    hoy: null,
    historial: [],
  });
  const [vista, setVista] = useState("turno"); // "turno" | "hoy"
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
    // Si se abre o se cierra el turno desde el menú, esta pantalla se actualiza sola
    window.addEventListener("turno-cambiado", cargar);
    return () => {
      clearTimeout(primeraCarga);
      window.removeEventListener("turno-cambiado", cargar);
    };
  }, [cargar]);

  const { cargando, error, turno, cuadre, hoy, historial } = estado;

  if (cargando) {
    return (
      <div className="flex justify-center py-24 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const cerrados = historial.filter((t) => t.estado === "CERRADO");
  const porMetodo = cuadre?.resumen.por_metodo;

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
                Comprobantes anotados {formatoPesos(cuadre.comprobantes.total)}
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
              </p>
            </div>
          </div>

          <Comprobantes
            comprobantes={cuadre.comprobantes}
            cobrado={porMetodo.TRANSFERENCIA.total}
            onCambio={(comprobantes) =>
              setEstado((anterior) => ({
                ...anterior,
                cuadre: { ...anterior.cuadre, comprobantes },
              }))
            }
          />
        </>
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
        <Modal titulo="Detalle del turno" onCerrar={() => setDetalle(null)}>
          <ResumenCierre turno={detalle} />
        </Modal>
      )}
    </div>
  );
}

export default Turno;
