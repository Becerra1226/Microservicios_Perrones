import { useState } from "react";
import { formatoPesos, mensajeDe } from "../../../utils/formato";
import { quitarGastoSinTurno } from "../../../API/gastosApi";
import { nombreDeMetodo } from "../../../utils/metodosPago";
import {
  COLOR_VARIABLES,
  COLOR_FIJOS,
  etiquetaFecha,
  porcentaje,
  cambioContra,
  NOMBRE_PERIODICIDAD,
} from "../../../utils/gastos";

// Piezas de las estadísticas de gastos que usa la sección Ventas y gastos

export function Tarjeta({ titulo, valor, detalle, destacada = false }) {
  return (
    <div className={`rounded-xl border p-4 ${destacada ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"}`}>
      <p className={`text-xs font-semibold uppercase tracking-wide ${destacada ? "text-slate-300" : "text-slate-400"}`}>{titulo}</p>
      <p className="mt-1 text-2xl font-black">{valor}</p>
      {detalle && <p className={`mt-0.5 text-xs ${destacada ? "text-slate-300" : "text-slate-400"}`}>{detalle}</p>}
    </div>
  );
}

// Dos series (variables y fijos): la leyenda siempre va a la vista
export function Leyenda() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_VARIABLES }} />
        Variables (los del turno y las compras de inventario)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_FIJOS }} />
        Fijos (arriendo, nómina, servicios...)
      </span>
    </p>
  );
}

// Barra horizontal partida en variables y fijos (2 px de aire entre las dos partes)
export function BarraPartida({ variables, fijos, maximo, alto = "h-2.5" }) {
  const ancho = (valor) => (maximo > 0 ? (valor / maximo) * 100 : 0);
  return (
    <div className={`flex ${alto} gap-0.5 overflow-hidden rounded-r bg-slate-100`} role="presentation">
      {variables > 0 && <div style={{ width: `${ancho(variables)}%`, backgroundColor: COLOR_VARIABLES }} className="min-w-0.5" />}
      {fijos > 0 && <div style={{ width: `${ancho(fijos)}%`, backgroundColor: COLOR_FIJOS }} className="min-w-0.5" />}
    </div>
  );
}

export function Cambio({ actual, anterior }) {
  const cambio = cambioContra(actual, anterior);
  if (!cambio) return null;
  return <span className="text-xs text-slate-400">{cambio.texto}</span>;
}

export function PorCategoria({ resumen, ventasNetas = null }) {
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
                {ventasNetas > 0 && <span className="ml-2 text-xs text-slate-400">· {porcentaje(c.total, ventasNetas)}% de las ventas</span>}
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

// Un gasto sin turno (compra de inventario fuera de la caja) se puede quitar si se anotó mal;
// los de un turno se quitan desde ese turno. Pide confirmar antes de quitarlo.
function QuitarGasto({ gasto, onQuitado }) {
  const [paso, setPaso] = useState("inicio"); // inicio | confirmar | quitando
  const [error, setError] = useState("");
  const quitar = async () => {
    setPaso("quitando");
    setError("");
    try {
      await quitarGastoSinTurno(gasto.id);
      onQuitado();
    } catch (err) {
      setError(mensajeDe(err));
      setPaso("inicio");
    }
  };
  if (paso === "inicio") {
    return (
      <span className="block">
        <button
          type="button"
          onClick={() => setPaso("confirmar")}
          aria-label={`Quitar el gasto ${gasto.motivo}`}
          className="cursor-pointer text-xs font-semibold text-red-600 hover:underline"
        >
          Quitar
        </button>
        {error && <span className="block text-xs text-red-600">{error}</span>}
      </span>
    );
  }
  return (
    <span className="flex items-center justify-end gap-2 text-xs">
      <button type="button" onClick={quitar} disabled={paso === "quitando"} className="cursor-pointer font-bold text-red-600 hover:underline disabled:opacity-50">
        {paso === "quitando" ? "Quitando..." : "Sí, quitar"}
      </button>
      <button type="button" onClick={() => setPaso("inicio")} disabled={paso === "quitando"} className="cursor-pointer text-slate-500 hover:underline disabled:opacity-50">
        No
      </button>
    </span>
  );
}

export function ListaDeGastos({ resumen, onQuitado }) {
  if (resumen.lista.length === 0) return null;
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">
        Ver los gastos variables anotados ({resumen.variables.cantidad})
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
              <th className="py-1.5 pl-3"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {resumen.lista.map((g) => (
              <tr key={g.id}>
                <td className="py-1.5 pr-3 whitespace-nowrap text-slate-500">{etiquetaFecha(String(g.creado_en).slice(0, 10))}</td>
                <td className="py-1.5 pr-3 text-slate-800">{g.motivo}</td>
                <td className="py-1.5 pr-3 text-slate-500">{g.categoria || "—"}</td>
                <td className="py-1.5 pr-3 text-slate-500">{g.turno_id === null ? "Fuera de caja" : nombreDeMetodo(g.metodo_pago)}</td>
                <td className="py-1.5 pr-3 text-slate-500">{g.registrado_por}</td>
                <td className="py-1.5 text-right font-semibold tabular-nums text-slate-900">{formatoPesos(g.valor)}</td>
                <td className="py-1.5 pl-3 text-right">{g.turno_id === null && <QuitarGasto gasto={g} onQuitado={onQuitado} />}</td>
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

export function FijosDelPeriodo({ resumen }) {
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
