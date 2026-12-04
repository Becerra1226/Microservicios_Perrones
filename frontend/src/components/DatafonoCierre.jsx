import DiferenciaCaja from "./DiferenciaCaja";
import ListaFacturasMetodo from "./ListaFacturasMetodo";
import { TEXTOS_CANTIDAD_COPIAS, TEXTOS_VALOR_DATAFONO } from "../utils/metodosPago";
import { formatoPesos } from "../utils/formato";

const Campo = ({ etiqueta, valor, onChange, deshabilitado, ayuda }) => (
  <label className="block text-sm font-medium text-slate-700">
    {etiqueta}
    <input
      type="text"
      inputMode="numeric"
      value={valor}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      disabled={deshabilitado}
      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
    />
    {ayuda && <span className="mt-1 block text-xs font-normal text-slate-400">{ayuda}</span>}
  </label>
);

// Cuadre del datáfono dentro del cierre: el cajero escribe lo que dice el cierre del datáfono
// (cuántas ventas y cuánto recaudó) y se compara contra las ventas con tarjeta del sistema.
// Si hay copias (vouchers) de más o de menos, la cantidad lo muestra.
//   datos: { cantidad, total } como texto      cobradas: { pagos, total } por tarjeta
//   facturas: la lista del resumen de ventas
function DatafonoCierre({ datos, onChange, cobradas, facturas, deshabilitado }) {
  const dioCantidad = datos.cantidad !== "";
  const dioTotal = datos.total !== "";
  const hayDatos = dioCantidad && dioTotal;

  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
        En el sistema hay <span className="font-bold text-slate-900">{cobradas.pagos}</span>{" "}
        {cobradas.pagos === 1 ? "venta" : "ventas"} con tarjeta por{" "}
        <span className="font-bold text-slate-900">{formatoPesos(cobradas.total)}</span>.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <Campo
          etiqueta="Ventas que dice el datáfono (o copias que tienes)"
          valor={datos.cantidad}
          onChange={(cantidad) => onChange({ ...datos, cantidad })}
          deshabilitado={deshabilitado}
        />
        <Campo
          etiqueta="Valor recaudado que dice el datáfono"
          valor={datos.total}
          onChange={(total) => onChange({ ...datos, total })}
          deshabilitado={deshabilitado}
          ayuda={dioTotal ? `= ${formatoPesos(Number(datos.total))}` : undefined}
        />
      </div>

      {hayDatos ? (
        <div className="space-y-2 rounded-xl border border-slate-200 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500">
              Cantidad: datáfono / sistema{" "}
              <span className="font-bold tabular-nums text-slate-900">
                {Number(datos.cantidad)} / {cobradas.pagos}
              </span>
            </span>
            <DiferenciaCaja
              diferencia={Number(datos.cantidad) - cobradas.pagos}
              textos={TEXTOS_CANTIDAD_COPIAS}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500">
              Valor: datáfono / sistema{" "}
              <span className="font-bold tabular-nums text-slate-900">
                {formatoPesos(Number(datos.total))} / {formatoPesos(cobradas.total)}
              </span>
            </span>
            <DiferenciaCaja
              diferencia={Number(datos.total) - cobradas.total}
              textos={TEXTOS_VALOR_DATAFONO}
            />
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-400">
          Opcional: escribe los dos datos del cierre del datáfono para compararlos con el sistema.
          {(dioCantidad || dioTotal) && (
            <span className="font-semibold text-amber-600"> Falta uno de los dos datos.</span>
          )}
        </p>
      )}

      <ListaFacturasMetodo facturas={facturas} metodo="TARJETA" cantidad={cobradas.pagos} />
    </div>
  );
}

export default DatafonoCierre;
