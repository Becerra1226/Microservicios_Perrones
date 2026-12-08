import { useState, useCallback } from "react";
import { Loader2 } from "lucide-react";
import { obtenerResumenGastos } from "../../../API/gastosApi";
import { obtenerResumenVentas } from "../../../API/facturacionApi";
import { formatoPesos, mensajeDe } from "../../../utils/formato";
import { nombreDeMetodo } from "../../../utils/metodosPago";
import {
  COLOR_VARIABLES,
  COLOR_FIJOS,
  etiquetaRango,
  etiquetaFecha,
  porcentaje,
  cambioContra,
  barrasDeGasto,
  NOMBRE_PERIODICIDAD,
} from "../../../utils/gastos";
import SelectorDeRango from "../SelectorDeRango";

function Tarjeta({ titulo, valor, detalle, destacada = false }) {
  return (
    <div className={`rounded-xl border p-4 ${destacada ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"}`}>
      <p className={`text-xs font-semibold uppercase tracking-wide ${destacada ? "text-slate-300" : "text-slate-400"}`}>{titulo}</p>
      <p className="mt-1 text-2xl font-black">{valor}</p>
      {detalle && <p className={`mt-0.5 text-xs ${destacada ? "text-slate-300" : "text-slate-400"}`}>{detalle}</p>}
    </div>
  );
}

// Dos series (variables y fijos): la leyenda siempre va a la vista
function Leyenda() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_VARIABLES }} />
        Variables (los que se anotan en el turno)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_FIJOS }} />
        Fijos (arriendo, nómina, servicios...)
      </span>
    </p>
  );
}

// Barra horizontal partida en variables y fijos (2 px de aire entre las dos partes)
function BarraPartida({ variables, fijos, maximo, alto = "h-2.5" }) {
  const ancho = (valor) => (maximo > 0 ? (valor / maximo) * 100 : 0);
  return (
    <div className={`flex ${alto} gap-0.5 overflow-hidden rounded-r bg-slate-100`} role="presentation">
      {variables > 0 && <div style={{ width: `${ancho(variables)}%`, backgroundColor: COLOR_VARIABLES }} className="min-w-0.5" />}
      {fijos > 0 && <div style={{ width: `${ancho(fijos)}%`, backgroundColor: COLOR_FIJOS }} className="min-w-0.5" />}
    </div>
  );
}

function Cambio({ actual, anterior }) {
  const cambio = cambioContra(actual, anterior);
  if (!cambio) return null;
  return <span className="text-xs text-slate-400">{cambio.texto}</span>;
}

// Gasto por día (o por semana si el rango es largo): columnas apiladas, con el valor al pasar el cursor
function GraficoPorDia({ resumen }) {
  const barras = barrasDeGasto(resumen.por_dia);
  const mayor = Math.max(1, ...barras.map((b) => b.total));
  const cadaCuanto = Math.ceil(barras.length / 8); // etiquetas del eje: pocas, sin amontonarse
  const nombreUnidad = resumen.por_dia.length > 31 ? "semana" : "día";

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold text-slate-900">Gasto por {nombreUnidad}</h3>
        <span className="text-xs text-slate-400">El más alto: {formatoPesos(mayor)}</span>
      </div>
      <div className="flex h-40 items-end gap-0.5 border-b border-slate-200" role="img" aria-label={`Gasto por ${nombreUnidad}`}>
        {barras.map((b) => (
          <div
            key={b.clave}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
            title={`${b.etiqueta}: ${formatoPesos(b.total)} (variables ${formatoPesos(b.variables)}, fijos ${formatoPesos(b.fijos)})`}
          >
            <div className="flex w-full max-w-6 flex-col justify-end gap-0.5" style={{ height: `${(b.total / mayor) * 100}%` }}>
              {b.fijos > 0 && <div className="min-h-0.5 rounded-t" style={{ flexGrow: b.fijos, backgroundColor: COLOR_FIJOS }} />}
              {b.variables > 0 && (
                <div className={`min-h-0.5 ${b.fijos > 0 ? "" : "rounded-t"}`} style={{ flexGrow: b.variables, backgroundColor: COLOR_VARIABLES }} />
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-0.5 text-[10px] text-slate-400" aria-hidden="true">
        {barras.map((b, i) => (
          <span key={b.clave} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
            {i % cadaCuanto === 0 ? etiquetaFecha(b.clave) : ""}
          </span>
        ))}
      </div>
      <Leyenda />
    </section>
  );
}

function PorCategoria({ resumen }) {
  const filas = resumen.por_categoria;
  const mayor = Math.max(1, ...filas.map((c) => c.total));
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-bold text-slate-900">Gastos por categoría</h3>
      <ul className="space-y-2">
        {filas.map((c) => (
          <li key={c.categoria_id ?? "sin"} className="text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate font-medium text-slate-800">{c.nombre}</span>
              <span className="shrink-0">
                <span className="font-bold tabular-nums text-slate-900">{formatoPesos(c.total)}</span>
                <span className="ml-2 text-xs text-slate-400">{porcentaje(c.total, resumen.total)}%</span>
              </span>
            </div>
            <div className="mt-1">
              <BarraPartida variables={c.variables} fijos={c.fijos} maximo={mayor} />
            </div>
            <div className="mt-0.5">
              <Cambio actual={c.total} anterior={c.anterior} />
            </div>
          </li>
        ))}
      </ul>
      <Leyenda />
    </section>
  );
}

function ListaDeGastos({ resumen }) {
  if (resumen.lista.length === 0) return null;
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">
        Ver los gastos anotados en los turnos ({resumen.variables.cantidad})
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-400">
            <tr>
              <th className="py-1.5 pr-3">Fecha</th>
              <th className="py-1.5 pr-3">Motivo</th>
              <th className="py-1.5 pr-3">Categoría</th>
              <th className="py-1.5 pr-3">Pago</th>
              <th className="py-1.5 pr-3">Anotó</th>
              <th className="py-1.5 text-right">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {resumen.lista.map((g) => (
              <tr key={g.id}>
                <td className="py-1.5 pr-3 whitespace-nowrap text-slate-500">{etiquetaFecha(String(g.creado_en).slice(0, 10))}</td>
                <td className="py-1.5 pr-3 text-slate-800">{g.motivo}</td>
                <td className="py-1.5 pr-3 text-slate-500">{g.categoria || "—"}</td>
                <td className="py-1.5 pr-3 text-slate-500">{nombreDeMetodo(g.metodo_pago)}</td>
                <td className="py-1.5 pr-3 text-slate-500">{g.registrado_por}</td>
                <td className="py-1.5 text-right font-semibold tabular-nums text-slate-900">{formatoPesos(g.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!resumen.lista_completa && (
        <p className="mt-2 text-xs text-slate-400">Se muestran los {resumen.lista.length} más recientes; los totales de arriba incluyen todos.</p>
      )}
    </details>
  );
}

function FijosDelPeriodo({ resumen }) {
  if (resumen.fijos_detalle.length === 0) return null;
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">
        Ver los gastos fijos que cuentan en este periodo ({resumen.fijos_detalle.length})
      </summary>
      <ul className="mt-3 divide-y divide-slate-100 text-sm">
        {resumen.fijos_detalle.map((f) => (
          <li key={f.id} className="flex items-baseline justify-between gap-3 py-1.5">
            <span className="min-w-0">
              <span className="block truncate text-slate-800">{f.nombre}</span>
              <span className="block text-xs text-slate-400">
                {f.categoria} · {formatoPesos(f.valor)} {NOMBRE_PERIODICIDAD[f.periodicidad]}
              </span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-slate-900">{formatoPesos(f.causado)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-400">Cada gasto fijo se reparte por días: así un periodo corto cuenta solo la parte que le toca.</p>
    </details>
  );
}

// Estadísticas de gastos de un periodo: cuánto se gastó, en qué, cómo se reparte entre fijos y variables,
// día por día y qué queda después de restarlo a las ventas.
function EstadisticasGastos() {
  const [estado, setEstado] = useState({ cargando: true, error: "", resumen: null, ventas: null });

  const consultar = useCallback(async (desde, hasta) => {
    setEstado((a) => ({ ...a, cargando: true, error: "" }));
    try {
      const [resumen, ventas] = await Promise.all([
        obtenerResumenGastos(desde, hasta),
        // Sin ventas se siguen mostrando los gastos, solo falta la cuenta de lo que queda
        obtenerResumenVentas(desde, hasta).catch(() => null),
      ]);
      setEstado({ cargando: false, error: "", resumen, ventas });
    } catch (err) {
      setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err), resumen: null }));
    }
  }, []);

  const { cargando, error, resumen, ventas } = estado;
  const ventasNetas = ventas ? Math.round(ventas.subtotal - (ventas.devoluciones?.total || 0)) : null;

  return (
    <div className="space-y-5">
      <SelectorDeRango onConsultar={consultar} cargando={cargando} inicial="mes" />

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {cargando && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {!cargando && resumen && (
        <>
          <p className="text-sm text-slate-500">Gastos entre el {etiquetaRango(resumen.desde, resumen.hasta)}</p>

          {resumen.total === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              No hay gastos en este rango. Los de caja se anotan en cada turno; el arriendo, la nómina y los servicios se
              definen en la pestaña Gastos fijos.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tarjeta
                  titulo="Total de gastos"
                  valor={formatoPesos(resumen.total)}
                  destacada
                  detalle={
                    cambioContra(resumen.total, resumen.anterior.total)
                      ? `${cambioContra(resumen.total, resumen.anterior.total).texto} (${etiquetaRango(resumen.anterior.desde, resumen.anterior.hasta)})`
                      : null
                  }
                />
                <Tarjeta
                  titulo="Fijos"
                  valor={formatoPesos(resumen.fijos.total)}
                  detalle={`${porcentaje(resumen.fijos.total, resumen.total)}% del total`}
                />
                <Tarjeta
                  titulo="Variables"
                  valor={formatoPesos(resumen.variables.total)}
                  detalle={`${resumen.variables.cantidad} ${resumen.variables.cantidad === 1 ? "anotado" : "anotados"} en turnos`}
                />
                {ventasNetas !== null && (
                  <Tarjeta
                    titulo="Ventas menos gastos"
                    valor={`${ventasNetas - resumen.total < 0 ? "-" : ""}${formatoPesos(Math.abs(ventasNetas - resumen.total))}`}
                    detalle={`Ventas ${formatoPesos(ventasNetas)} sin propinas ni devoluciones`}
                  />
                )}
              </div>
              {ventasNetas !== null && (
                <p className="-mt-2 text-xs text-slate-400">
                  Es una cuenta aproximada: no incluye el costo de los insumos ni lo que se paga fuera del sistema.
                </p>
              )}

              <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="font-bold text-slate-900">Fijos contra variables</h3>
                <BarraPartida variables={resumen.variables.total} fijos={resumen.fijos.total} maximo={resumen.total} alto="h-4" />
                <p className="flex flex-wrap justify-between gap-x-4 text-sm text-slate-600">
                  <span>
                    Variables: <b className="text-slate-900">{formatoPesos(resumen.variables.total)}</b> ({porcentaje(resumen.variables.total, resumen.total)}%)
                  </span>
                  <span>
                    Fijos: <b className="text-slate-900">{formatoPesos(resumen.fijos.total)}</b> ({porcentaje(resumen.fijos.total, resumen.total)}%)
                  </span>
                </p>
                <Leyenda />
              </section>

              <PorCategoria resumen={resumen} />
              <GraficoPorDia resumen={resumen} />
              <ListaDeGastos resumen={resumen} />
              <FijosDelPeriodo resumen={resumen} />
            </>
          )}
        </>
      )}
    </div>
  );
}

export default EstadisticasGastos;
