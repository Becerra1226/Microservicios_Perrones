import { useState, useEffect, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { obtenerResumenGastos } from "../../../API/gastosApi";
import { obtenerResumenVentas, obtenerVentasPorDia } from "../../../API/facturacionApi";
import { formatoPesos, mensajeDe } from "../../../utils/formato";
import { nombreDeMetodo } from "../../../utils/metodosPago";
import { COLOR_VARIABLES, COLOR_FIJOS, etiquetaRango, etiquetaFecha, porcentaje, cambioContra } from "../../../utils/gastos";
import { COLOR_VENTAS, juntarPorDia, barrasDe, acumulado, pesosConSigno, MAX_DIAS_POR_DIA } from "../../../utils/ventasGastos";
import { Tarjeta, Leyenda, BarraPartida, PorCategoria, ListaDeGastos, FijosDelPeriodo } from "./piezas";

const METODOS = ["EFECTIVO", "TARJETA", "TRANSFERENCIA"];

const netas = (ventas) => Math.round(ventas.subtotal - (ventas.devoluciones?.total || 0));

function LeyendaVentasGastos() {
  const punto = (color, texto) => (
    <span className="flex items-center gap-1.5">
      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
      {texto}
    </span>
  );
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
      {punto(COLOR_VENTAS, "Ventas (sin propinas ni devoluciones)")}
      {punto(COLOR_VARIABLES, "Gastos variables")}
      {punto(COLOR_FIJOS, "Gastos fijos")}
    </p>
  );
}

// Elegir si el gráfico va por día o por semana (más de 31 días solo se ofrece por semana)
function Unidad({ dias, valor, onCambio }) {
  if (dias <= 7) return null;
  const boton = (clave, texto, deshabilitado = false) => (
    <button
      type="button"
      disabled={deshabilitado}
      onClick={() => onCambio(clave)}
      aria-pressed={valor === clave}
      title={deshabilitado ? `Por día solo hasta ${MAX_DIAS_POR_DIA} días` : undefined}
      className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
        valor === clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
      }`}
    >
      {texto}
    </button>
  );
  return (
    <div className="flex gap-1.5" role="group" aria-label="Agrupar por">
      {boton("dia", "Por día", dias > MAX_DIAS_POR_DIA)}
      {boton("semana", "Por semana")}
    </div>
  );
}

function EjeX({ barras }) {
  const cadaCuanto = Math.ceil(barras.length / 8); // pocas etiquetas, sin amontonarse
  return (
    <div className="flex gap-0.5 text-[10px] text-slate-400" aria-hidden="true">
      {barras.map((b, i) => (
        <span key={b.clave} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
          {i % cadaCuanto === 0 ? etiquetaFecha(b.clave) : ""}
        </span>
      ))}
    </div>
  );
}

// Por cada día (o semana): una barra de ventas al lado de una barra de gastos partida en variables y fijos
function GraficoVentasGastos({ barras, unidad, dias, onUnidad }) {
  const mayor = Math.max(1, ...barras.map((b) => Math.max(b.ventas, 0, b.gastos)));
  const alto = (valor) => `${(Math.max(valor, 0) / mayor) * 100}%`;
  const nombreUnidad = unidad === "semana" ? "semana" : "día";

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-slate-900">Ventas contra gastos por {nombreUnidad}</h3>
        <Unidad dias={dias} valor={unidad} onCambio={onUnidad} />
      </div>
      <div className="flex h-44 items-end gap-0.5 border-b border-slate-200" role="img" aria-label={`Ventas contra gastos por ${nombreUnidad}`}>
        {barras.map((b) => (
          <div
            key={b.clave}
            className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5"
            title={`${b.etiqueta}: ventas ${pesosConSigno(b.ventas)} · gastos ${formatoPesos(b.gastos)} (variables ${formatoPesos(b.variables)}, fijos ${formatoPesos(b.fijos)}) · queda ${pesosConSigno(b.queda)}`}
          >
            <div
              className="w-full max-w-3 rounded-t"
              style={{ height: alto(b.ventas), minHeight: b.ventas > 0 ? 2 : 0, backgroundColor: COLOR_VENTAS }}
            />
            <div className="flex w-full max-w-3 flex-col justify-end gap-0.5" style={{ height: alto(b.gastos) }}>
              {b.fijos > 0 && <div className="min-h-0.5 rounded-t" style={{ flexGrow: b.fijos, backgroundColor: COLOR_FIJOS }} />}
              {b.variables > 0 && (
                <div className={`min-h-0.5 ${b.fijos > 0 ? "" : "rounded-t"}`} style={{ flexGrow: b.variables, backgroundColor: COLOR_VARIABLES }} />
              )}
            </div>
          </div>
        ))}
      </div>
      <EjeX barras={barras} />
      <LeyendaVentasGastos />

      <details>
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">
          Ver los valores {unidad === "semana" ? "semana por semana" : "día por día"}
        </summary>
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="py-1.5 pr-3">{unidad === "semana" ? "Semana" : "Día"}</th>
                <th className="py-1.5 pr-3 text-right">Ventas</th>
                <th className="py-1.5 pr-3 text-right">Gastos</th>
                <th className="py-1.5 text-right">Queda</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {barras.map((b) => (
                <tr key={b.clave}>
                  <td className="py-1.5 pr-3 whitespace-nowrap text-slate-600">{b.etiqueta}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{pesosConSigno(b.ventas)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatoPesos(b.gastos)}</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums text-slate-900">{pesosConSigno(b.queda)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// Lo que va quedando después de gastos, sumado a lo largo del periodo (una sola línea; la raya punteada es el cero)
function GraficoAcumulado({ barras, unidad }) {
  const puntos = acumulado(barras);
  if (puntos.length < 2) return null;

  const valores = puntos.map((p) => p.acumulado);
  const maximo = Math.max(0, ...valores);
  const minimo = Math.min(0, ...valores);
  const rango = maximo - minimo || 1;
  const ANCHO = 600;
  const ALTO = 140;
  const x = (i) => (i / (puntos.length - 1)) * ANCHO;
  const y = (v) => 6 + (1 - (v - minimo) / rango) * (ALTO - 12);
  const final = valores[valores.length - 1];

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold text-slate-900">Lo que va quedando</h3>
        <span className="text-xs text-slate-400">
          Ventas menos gastos, sumado {unidad === "semana" ? "semana a semana" : "día a día"}: termina en{" "}
          <b className="text-slate-700">{pesosConSigno(final)}</b>
        </span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" className="h-36 w-full" role="img" aria-label="Ventas menos gastos acumulado">
          <line x1="0" x2={ANCHO} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          <polyline
            points={puntos.map((p, i) => `${x(i)},${y(p.acumulado)}`).join(" ")}
            fill="none"
            stroke="#0f172a"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span className="pointer-events-none absolute left-0 top-0 rounded bg-white/80 px-1 text-[10px] text-slate-400">{pesosConSigno(maximo)}</span>
        <span className="pointer-events-none absolute bottom-0 left-0 rounded bg-white/80 px-1 text-[10px] text-slate-400">{pesosConSigno(minimo)}</span>
        <div className="absolute inset-0 flex">
          {puntos.map((p) => (
            <div
              key={p.clave}
              className="h-full min-w-0 flex-1"
              title={`${p.etiqueta}: queda ${pesosConSigno(p.queda)} · acumulado ${pesosConSigno(p.acumulado)}`}
            />
          ))}
        </div>
      </div>
      <EjeX barras={puntos} />
    </section>
  );
}

// Lo cobrado por cada método de pago, con el cambio contra el periodo anterior
function VentasPorMetodo({ ventas, ventasAnt }) {
  const total = METODOS.reduce((s, m) => s + ventas.por_metodo[m].total, 0);
  const mayor = Math.max(1, ...METODOS.map((m) => ventas.por_metodo[m].total));
  if (total === 0) return null;

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-bold text-slate-900">Ventas por método de pago</h3>
      <ul className="space-y-2">
        {METODOS.map((m) => {
          const valor = ventas.por_metodo[m].total;
          const cambio = ventasAnt ? cambioContra(valor, ventasAnt.por_metodo[m].total) : null;
          return (
            <li key={m} className="text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium text-slate-800">{nombreDeMetodo(m)}</span>
                <span className="shrink-0">
                  <span className="font-bold tabular-nums text-slate-900">{formatoPesos(valor)}</span>
                  <span className="ml-2 text-xs text-slate-400">{porcentaje(valor, total)}%</span>
                </span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-r bg-slate-100" role="presentation">
                <div className="h-full min-w-0.5" style={{ width: `${(valor / mayor) * 100}%`, backgroundColor: COLOR_VENTAS }} />
              </div>
              {cambio && <p className="mt-0.5 text-xs text-slate-400">{cambio.texto}</p>}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-400">Lo cobrado en el periodo, con propinas y antes de devoluciones.</p>
    </section>
  );
}

// Ventas contra gastos de un periodo: cuánto entró, cuánto salió, qué queda y en qué se fue.
//   desde / hasta: AAAA-MM-DD (los elige el selector de la sección)
function ComparativoVentasGastos({ desde, hasta }) {
  const [estado, setEstado] = useState({ cargando: true, error: "", datos: null });
  const [eleccion, setEleccion] = useState(null); // "dia" | "semana" | null (lo decide el largo del rango)
  const [recarga, setRecarga] = useState(0); // sube al quitar un gasto: vuelve a pedir los datos

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(async () => {
      setEstado((a) => ({ ...a, cargando: true, error: "" }));
      try {
        const [gastos, ventas, porDia] = await Promise.all([
          obtenerResumenGastos(desde, hasta),
          obtenerResumenVentas(desde, hasta),
          obtenerVentasPorDia(desde, hasta),
        ]);
        // El periodo anterior es solo para comparar: si falla, se muestra todo lo demás
        const ventasAnt = await obtenerResumenVentas(gastos.anterior.desde, gastos.anterior.hasta).catch(() => null);
        if (activo) setEstado({ cargando: false, error: "", datos: { gastos, ventas, porDia, ventasAnt } });
      } catch (err) {
        if (activo) setEstado({ cargando: false, error: mensajeDe(err), datos: null });
      }
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [desde, hasta, recarga]);

  const { cargando, error, datos } = estado;

  const dias = useMemo(() => (datos ? juntarPorDia(datos.porDia.dias, datos.gastos.por_dia) : []), [datos]);
  const unidad = dias.length > MAX_DIAS_POR_DIA ? "semana" : eleccion || "dia";
  const barras = useMemo(() => barrasDe(dias, unidad === "semana"), [dias, unidad]);

  if (cargando) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (error) {
    return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>;
  }

  if (!datos) return null;

  const { gastos, ventas, ventasAnt } = datos;
  const ventasNetas = netas(ventas);
  const queda = ventasNetas - gastos.total;
  const sinNada = ventas.facturas === 0 && gastos.total === 0;
  const cambioVentas = ventasAnt ? cambioContra(ventasNetas, netas(ventasAnt)) : null;
  const cambioGastos = cambioContra(gastos.total, gastos.anterior.total);
  const anterior = etiquetaRango(gastos.anterior.desde, gastos.anterior.hasta);

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-500">Ventas y gastos entre el {etiquetaRango(gastos.desde, gastos.hasta)}</p>

      {sinNada ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
          No hay ventas ni gastos en este rango.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tarjeta
              titulo="Ventas"
              valor={formatoPesos(ventasNetas)}
              detalle={cambioVentas ? `${cambioVentas.texto} (${anterior})` : "Sin propinas ni devoluciones"}
            />
            <Tarjeta
              titulo="Gastos"
              valor={formatoPesos(gastos.total)}
              detalle={cambioGastos ? `${cambioGastos.texto} (${anterior})` : `${gastos.variables.cantidad} anotados`}
            />
            <Tarjeta
              titulo="Queda"
              valor={pesosConSigno(queda)}
              destacada
              detalle={ventasNetas > 0 ? `Los gastos se llevan el ${porcentaje(gastos.total, ventasNetas)}% de las ventas` : "Ventas menos gastos"}
            />
            <Tarjeta
              titulo="Facturas"
              valor={ventas.facturas}
              detalle={ventas.facturas > 0 ? `Promedio ${formatoPesos(Math.round(ventas.total / ventas.facturas))}` : null}
            />
          </div>
          <p className="-mt-2 text-xs text-slate-400">
            Es una cuenta aproximada: cuenta las compras de inventario que se anotaron con su valor, pero no el costo de los insumos que ya había ni lo que se paga fuera del sistema.
          </p>

          <GraficoVentasGastos barras={barras} unidad={unidad} dias={dias.length} onUnidad={setEleccion} />
          <GraficoAcumulado barras={barras} unidad={unidad} />
          <VentasPorMetodo ventas={ventas} ventasAnt={ventasAnt} />

          {gastos.total > 0 && (
            <>
              <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="font-bold text-slate-900">Gastos fijos contra variables</h3>
                <BarraPartida variables={gastos.variables.total} fijos={gastos.fijos.total} maximo={gastos.total} alto="h-4" />
                <p className="flex flex-wrap justify-between gap-x-4 text-sm text-slate-600">
                  <span>
                    Variables: <b className="text-slate-900">{formatoPesos(gastos.variables.total)}</b> ({porcentaje(gastos.variables.total, gastos.total)}%)
                  </span>
                  <span>
                    Fijos: <b className="text-slate-900">{formatoPesos(gastos.fijos.total)}</b> ({porcentaje(gastos.fijos.total, gastos.total)}%)
                  </span>
                </p>
                <Leyenda />
              </section>

              <PorCategoria resumen={gastos} ventasNetas={ventasNetas} />
              <ListaDeGastos resumen={gastos} onQuitado={() => setRecarga((n) => n + 1)} />
              <FijosDelPeriodo resumen={gastos} />
            </>
          )}
        </>
      )}
    </div>
  );
}

export default ComparativoVentasGastos;
