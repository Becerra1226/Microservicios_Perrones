import { useState, useEffect, useCallback } from "react";
import { Loader2, Receipt, Banknote, CreditCard, Smartphone } from "lucide-react";
import { obtenerResumenVentas } from "../../API/facturacionApi";
import { formatoPesos, mensajeDe, fechaLocal } from "../../utils/formato";

const METODOS = [
  { clave: "EFECTIVO", nombre: "Efectivo", icono: Banknote },
  { clave: "TARJETA", nombre: "Tarjeta", icono: CreditCard },
  { clave: "TRANSFERENCIA", nombre: "Transferencia", icono: Smartphone },
];

function Tarjeta({ titulo, valor, destacada = false }) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        destacada ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"
      }`}
    >
      <p className={`text-xs font-semibold uppercase tracking-wide ${destacada ? "text-slate-300" : "text-slate-400"}`}>
        {titulo}
      </p>
      <p className="mt-1 text-2xl font-black">{valor}</p>
    </div>
  );
}

function AdminVentas() {
  const [desde, setDesde] = useState(() => fechaLocal());
  const [hasta, setHasta] = useState(() => fechaLocal());
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const consultar = useCallback(async (d, h) => {
    setCargando(true);
    setError("");
    try {
      setResumen(await obtenerResumenVentas(d, h));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(() => consultar(fechaLocal(), fechaLocal()), 0);
    return () => clearTimeout(primeraCarga);
  }, [consultar]);

  // Atajos de rango: cambian las fechas y consultan de una vez
  const elegirRango = (diasDesde, diasHasta = 0) => {
    const d = fechaLocal(diasDesde);
    const h = fechaLocal(diasHasta);
    setDesde(d);
    setHasta(h);
    consultar(d, h);
  };

  const esteMes = () => {
    const hoy = fechaLocal();
    const d = `${hoy.slice(0, 8)}01`;
    setDesde(d);
    setHasta(hoy);
    consultar(d, hoy);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          consultar(desde, hasta);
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
        <button
          type="submit"
          disabled={cargando}
          className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60"
        >
          Consultar
        </button>
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => elegirRango(0)} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Hoy
          </button>
          <button type="button" onClick={() => elegirRango(1, 1)} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Ayer
          </button>
          <button type="button" onClick={() => elegirRango(6)} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Últimos 7 días
          </button>
          <button type="button" onClick={esteMes} className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-slate-600 hover:bg-slate-50">
            Este mes
          </button>
        </div>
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

      {!cargando && resumen && (
        <>
          <p className="text-sm text-slate-500">
            {resumen.desde === resumen.hasta
              ? `Ventas del ${resumen.desde}`
              : `Ventas del ${resumen.desde} al ${resumen.hasta}`}
          </p>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tarjeta titulo="Facturas" valor={resumen.facturas} />
            <Tarjeta titulo="Productos (subtotal)" valor={formatoPesos(resumen.subtotal)} />
            <Tarjeta titulo="Propinas" valor={formatoPesos(resumen.propinas)} />
            <Tarjeta titulo="Total cobrado" valor={formatoPesos(resumen.total)} destacada />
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
                  <th className="px-4 py-3">Fecha y hora</th>
                  <th className="px-4 py-3 text-right">Subtotal</th>
                  <th className="px-4 py-3 text-right">Propina</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {resumen.lista.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                      <Receipt className="mx-auto mb-2 h-8 w-8 opacity-30" />
                      No hay facturas en este rango
                    </td>
                  </tr>
                )}
                {resumen.lista.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-3 font-semibold">{f.codigo}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(f.fecha_facturacion).toLocaleString("es-CO", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-3 text-right">{formatoPesos(f.subtotal)}</td>
                    <td className="px-4 py-3 text-right">{formatoPesos(f.propina)}</td>
                    <td className="px-4 py-3 text-right font-bold">{formatoPesos(f.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {resumen.facturas > resumen.lista.length && (
            <p className="text-xs text-slate-500">
              Se muestran las {resumen.lista.length} facturas más recientes; los totales incluyen todas.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default AdminVentas;
