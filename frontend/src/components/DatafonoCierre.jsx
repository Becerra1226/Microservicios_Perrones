import DiferenciaCaja from "./DiferenciaCaja";
import ListaFacturasMetodo from "./ListaFacturasMetodo";
import { TEXTOS_VALOR_DATAFONO } from "../utils/metodosPago";
import { formatoPesos } from "../utils/formato";

// Cuadre del datáfono dentro del cierre: el cajero escribe el total que le da el datáfono en
// su cierre (obligatorio, aunque sea una sola venta de $2.000: quien revisa los cuadres lo
// necesita) y se compara contra lo cobrado con tarjeta en el sistema. Si no coincide, desde
// aquí mismo puede ver cuáles ventas fueron con tarjeta.
//   total: el valor escrito (texto, vacío si no lo ha puesto)      onChange(texto)
//   cobradas: { pagos, total } cobrado con tarjeta                  facturas: lista del resumen
function DatafonoCierre({ total, onChange, cobradas, facturas, deshabilitado }) {
  const dioTotal = total !== "";

  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
        En el sistema hay cobrado con tarjeta{" "}
        <span className="font-bold text-slate-900">{formatoPesos(cobradas.total)}</span>.
      </p>

      <label className="block text-sm font-medium text-slate-700">
        Total que dice el papel del datáfono
        <input
          type="text"
          inputMode="numeric"
          value={total}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
          disabled={deshabilitado}
          placeholder="Escríbelo aquí"
          aria-required="true"
          className="mt-1 block w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
        />
        {dioTotal ? (
          <span className="mt-1 block text-xs font-normal text-slate-400">= {formatoPesos(Number(total))}</span>
        ) : (
          <span className="mt-1 block text-xs font-normal text-amber-600">
            Obligatorio. Si no hubo ventas con tarjeta, escribe 0.
          </span>
        )}
      </label>

      {dioTotal && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-4 text-sm">
          <span className="text-slate-500">
            Datáfono / sistema{" "}
            <span className="font-bold tabular-nums text-slate-900">
              {formatoPesos(Number(total))} / {formatoPesos(cobradas.total)}
            </span>
          </span>
          <DiferenciaCaja diferencia={Number(total) - cobradas.total} textos={TEXTOS_VALOR_DATAFONO} />
        </div>
      )}

      <ListaFacturasMetodo facturas={facturas} metodo="TARJETA" />
    </div>
  );
}

export default DatafonoCierre;
