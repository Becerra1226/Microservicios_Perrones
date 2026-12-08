import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { obtenerProductosVendidos } from "../../API/ordenesApi";
import { obtenerProductos } from "../../API/productosApi";
import { obtenerRecetas } from "../../API/inventarioApi";
import { formatoPesos, mensajeDe } from "../../utils/formato";
import { etiquetaRango, porcentaje, COLOR_VARIABLES } from "../../utils/gastos";

const VISTAS = [
  { clave: "cantidad", texto: "Más vendidos" },
  { clave: "dinero", texto: "Más ingresos" },
  { clave: "ganancia", texto: "Más ganancia" },
];
const MOSTRAR_AL_INICIO = 10;

const unidades = (n) => `${Number(n).toLocaleString("es-CO")} ${n === 1 ? "unidad" : "unidades"}`;

function Tarjeta({ titulo, valor, detalle, destacada = false }) {
  return (
    <div className={`rounded-xl border p-4 ${destacada ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"}`}>
      <p className={`text-xs font-semibold uppercase tracking-wide ${destacada ? "text-slate-300" : "text-slate-400"}`}>{titulo}</p>
      <p className="mt-1 text-2xl font-black">{valor}</p>
      {detalle && <p className={`mt-0.5 text-xs ${destacada ? "text-slate-300" : "text-slate-400"}`}>{detalle}</p>}
    </div>
  );
}

// Lo que más sale del menú en un rango de fechas: por unidades, por dinero o por ganancia (venta menos el
// costo de la receta, solo para los productos que ya tienen receta), y los que casi no se venden.
function ProductosVendidos({ desde, hasta }) {
  const [estado, setEstado] = useState({ cargando: true, error: "", datos: null, menu: [], costos: null });
  const [vista, setVista] = useState("cantidad");
  const [verTodos, setVerTodos] = useState(false);

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      setEstado((a) => ({ ...a, cargando: true, error: "" }));
      Promise.all([
        obtenerProductosVendidos(desde, hasta),
        // El menú sirve para encontrar lo que no se vendió; si falla, el ranking sigue funcionando
        obtenerProductos().catch(() => []),
        // Sin inventario no hay costos: la columna de ganancia simplemente no se muestra
        obtenerRecetas().catch(() => null),
      ])
        .then(([datos, menu, recetas]) => {
          if (!activo) return;
          const costos = recetas ? new Map(recetas.map((r) => [Number(r.producto_id), Number(r.costo)])) : null;
          setEstado({ cargando: false, error: "", datos, menu: Array.isArray(menu) ? menu : [], costos });
        })
        .catch((err) => activo && setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err), datos: null })));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [desde, hasta]);

  const { cargando, error, datos, menu, costos } = estado;

  if (cargando) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }
  if (error) return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>;
  if (!datos) return null;

  if (datos.productos.length === 0) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
        No hubo ventas entre el {etiquetaRango(datos.desde, datos.hasta)}.
      </p>
    );
  }

  // Cada producto con su porcentaje y su ganancia (null si no tiene receta con costo)
  const filas = datos.productos.map((p) => {
    const costo = costos?.has(p.producto_id) && costos.get(p.producto_id) > 0 ? costos.get(p.producto_id) : null;
    return {
      ...p,
      porcentaje: porcentaje(p.cantidad, datos.unidades),
      ganancia: costo === null ? null : Math.round(p.total - p.cantidad * costo),
    };
  });
  const conGanancia = filas.filter((f) => f.ganancia !== null);
  const hayCostos = conGanancia.length > 0;

  const valorDe = { cantidad: (f) => f.cantidad, dinero: (f) => f.total, ganancia: (f) => f.ganancia };
  const ordenadas = (vista === "ganancia" ? conGanancia : filas)
    .slice()
    .sort((a, b) => valorDe[vista](b) - valorDe[vista](a) || b.cantidad - a.cantidad);
  const visibles = verTodos ? ordenadas : ordenadas.slice(0, MOSTRAR_AL_INICIO);
  const mayor = Math.max(1, ...ordenadas.map((f) => Math.max(0, valorDe[vista](f))));

  // Los que casi no se venden: todo el menú, incluidos los que no tuvieron ni una venta
  const vendidas = new Map(filas.map((f) => [f.producto_id, f.cantidad]));
  const pocoVendidos = menu
    .map((m) => ({ id: Number(m.id), nombre: m.nombre, cantidad: vendidas.get(Number(m.id)) || 0 }))
    .sort((a, b) => a.cantidad - b.cantidad || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, 8);

  const gananciaTotal = conGanancia.reduce((suma, f) => suma + f.ganancia, 0);
  const valorFila = (f) =>
    vista === "cantidad" ? unidades(f.cantidad) : vista === "dinero" ? formatoPesos(f.total) : formatoPesos(f.ganancia);

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-500">Lo vendido entre el {etiquetaRango(datos.desde, datos.hasta)} (pedidos ya cobrados)</p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tarjeta titulo="Unidades vendidas" valor={datos.unidades.toLocaleString("es-CO")} />
        <Tarjeta titulo="Pedidos cobrados" valor={datos.ordenes.toLocaleString("es-CO")} />
        <Tarjeta titulo="Vendido en productos" valor={formatoPesos(datos.total)} destacada />
        {hayCostos && (
          <Tarjeta
            titulo="Ganancia estimada"
            valor={formatoPesos(gananciaTotal)}
            detalle={`${conGanancia.length} de ${filas.length} productos con receta`}
          />
        )}
      </div>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {VISTAS.filter((v) => v.clave !== "ganancia" || hayCostos).map((v) => (
              <button
                key={v.clave}
                type="button"
                onClick={() => setVista(v.clave)}
                aria-pressed={vista === v.clave}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium ${
                  vista === v.clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {v.texto}
              </button>
            ))}
          </div>
          {vista === "ganancia" && (
            <p className="text-xs text-slate-400">Venta menos el costo de la receta con el costo actual de los insumos.</p>
          )}
        </div>

        <ol className="space-y-1.5">
          {visibles.map((f, i) => (
            <li key={f.producto_id} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 text-sm">
              <span className="text-right text-xs tabular-nums text-slate-400">{i + 1}</span>
              <div className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium text-slate-800">{f.nombre}</span>
                  <span className="shrink-0 text-xs text-slate-400">
                    {vista === "cantidad" ? `${f.porcentaje}% de lo vendido` : unidades(f.cantidad)}
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-r bg-slate-100" role="presentation">
                  <div
                    className="h-2 rounded-r"
                    style={{ width: `${Math.max(2, (Math.max(0, valorDe[vista](f)) / mayor) * 100)}%`, backgroundColor: COLOR_VARIABLES }}
                  />
                </div>
              </div>
              <span className="min-w-24 text-right font-bold tabular-nums text-slate-900">{valorFila(f)}</span>
            </li>
          ))}
        </ol>

        {ordenadas.length > MOSTRAR_AL_INICIO && (
          <button
            type="button"
            onClick={() => setVerTodos((v) => !v)}
            className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900"
          >
            {verTodos ? "Ver solo los primeros" : `Ver todos (${ordenadas.length})`}
          </button>
        )}
      </section>

      {pocoVendidos.length > 0 && (
        <details className="rounded-xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Los que casi no se venden</summary>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {pocoVendidos.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 py-1.5">
                <span className="truncate text-slate-800">{p.nombre}</span>
                <span className={`shrink-0 tabular-nums ${p.cantidad === 0 ? "font-semibold text-amber-700" : "text-slate-500"}`}>
                  {p.cantidad === 0 ? "No se vendió" : unidades(p.cantidad)}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-400">Sirve para decidir si algún producto se quita del menú.</p>
        </details>
      )}
    </div>
  );
}

export default ProductosVendidos;
