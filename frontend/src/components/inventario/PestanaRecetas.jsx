import { useState, useEffect, useCallback } from "react";
import { Loader2, Search, Pencil } from "lucide-react";
import Modal from "../admin/Modal";
import { obtenerRecetas, guardarReceta } from "../../API/inventarioApi";
import { obtenerProductos } from "../../API/productosApi";
import { formatoPesos, mensajeDe } from "../../utils/formato";
import { formatoCantidad, leerCantidad, soloCantidad, margenDe } from "../../utils/inventario";

const campo = "block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";

// Receta de un producto: cuánto de cada insumo gasta UNA unidad
function ModalReceta({ producto, receta, insumos, onCerrar, onGuardado }) {
  const activos = insumos.filter((i) => i.activo);
  const [filas, setFilas] = useState(() =>
    receta ? receta.ingredientes.map((i) => ({ insumo_id: String(i.insumo_id), cantidad: String(i.cantidad) })) : [{ insumo_id: "", cantidad: "" }],
  );
  const [estado, setEstado] = useState({ ocupado: false, error: "" });

  const cambiarFila = (k, cambios) => setFilas((a) => a.map((f, i) => (i === k ? { ...f, ...cambios } : f)));
  const validas = filas.filter((f) => f.insumo_id !== "" || f.cantidad !== "");
  const repetido = new Set(validas.map((f) => f.insumo_id)).size !== validas.length;
  const incompleta = validas.some((f) => f.insumo_id === "" || !(leerCantidad(f.cantidad) > 0));

  const costo = validas.reduce((suma, f) => {
    const insumo = activos.find((i) => String(i.id) === f.insumo_id);
    const n = leerCantidad(f.cantidad);
    return insumo && n > 0 ? suma + n * insumo.costo_promedio : suma;
  }, 0);
  const margen = margenDe(producto.precio, costo);

  const guardar = async (lista) => {
    if (estado.ocupado) return;
    setEstado({ ocupado: true, error: "" });
    try {
      await guardarReceta(producto.id, lista);
      onGuardado(lista.length === 0 ? `Receta quitada de ${producto.nombre}` : `Receta guardada: ${producto.nombre}`);
    } catch (err) {
      setEstado({ ocupado: false, error: mensajeDe(err) });
    }
  };

  const enviar = (e) => {
    e.preventDefault();
    guardar(validas.map((f) => ({ insumo_id: Number(f.insumo_id), cantidad: f.cantidad.replace(",", ".") })));
  };

  return (
    <Modal titulo={`Receta: ${producto.nombre}`} onCerrar={onCerrar} ocupado={estado.ocupado} ancho="max-w-xl">
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">
          Lo que gasta <b>una</b> unidad de este producto. Cada vez que se envíe un pedido a cocina, se descuenta esto del inventario.
        </p>
        <div className="space-y-2">
          {filas.map((f, k) => {
            const insumo = activos.find((i) => String(i.id) === f.insumo_id);
            return (
              <div key={k} className="flex items-center gap-2">
                <select
                  value={f.insumo_id}
                  onChange={(e) => cambiarFila(k, { insumo_id: e.target.value })}
                  aria-label={`Ingrediente ${k + 1}`}
                  className={`${campo} flex-1`}
                >
                  <option value="">Elige un insumo...</option>
                  {activos.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nombre} ({i.unidad})
                    </option>
                  ))}
                </select>
                <input
                  value={f.cantidad}
                  onChange={(e) => cambiarFila(k, { cantidad: soloCantidad(e.target.value) })}
                  inputMode="decimal"
                  placeholder={insumo ? insumo.unidad : "Cantidad"}
                  aria-label={`Cantidad del ingrediente ${k + 1}`}
                  className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-right text-sm font-bold"
                />
                <button
                  type="button"
                  onClick={() => setFilas((a) => (a.length === 1 ? [{ insumo_id: "", cantidad: "" }] : a.filter((_, i) => i !== k)))}
                  aria-label={`Quitar ingrediente ${k + 1}`}
                  className="cursor-pointer rounded-lg px-2 py-2 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setFilas((a) => [...a, { insumo_id: "", cantidad: "" }])}
          className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900"
        >
          + Agregar ingrediente
        </button>

        {validas.length > 0 && (
          <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            <p>
              Costo de una unidad: <b>{formatoPesos(Math.round(costo))}</b>
              {margen && (
                <>
                  {" "}
                  · se vende en {formatoPesos(margen.precio)} · ganancia {formatoPesos(Math.round(margen.ganancia))} ({margen.porcentaje}%)
                </>
              )}
            </p>
            {costo === 0 && <p className="text-xs text-slate-400">Aún no hay costos: se calculan con lo que pagas en cada compra.</p>}
          </div>
        )}
        {repetido && <p className="text-sm text-red-600">Un insumo está repetido en la receta.</p>}
        {estado.error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{estado.error}</div>}

        <div className="flex items-center justify-between gap-2 pt-1">
          {receta ? (
            <button
              type="button"
              onClick={() => guardar([])}
              disabled={estado.ocupado}
              className="cursor-pointer text-sm font-semibold text-red-600 hover:underline disabled:opacity-50"
            >
              Quitar la receta
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCerrar}
              disabled={estado.ocupado}
              className="cursor-pointer rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={estado.ocupado || validas.length === 0 || repetido || incompleta}
              className="cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {estado.ocupado ? "Guardando..." : "Guardar receta"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// Lista de productos del menú con su receta, costo y margen
function PestanaRecetas({ insumos, onAviso }) {
  const [estado, setEstado] = useState({ cargando: true, error: "", productos: [], recetas: [] });
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const [productos, recetas] = await Promise.all([obtenerProductos(), obtenerRecetas()]);
      setEstado({ cargando: false, error: "", productos, recetas });
    } catch (err) {
      setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [cargar]);

  const { cargando, error, productos, recetas } = estado;
  const recetaDe = (id) => recetas.find((r) => r.producto_id === Number(id));
  const texto = busqueda.trim().toLowerCase();
  const visibles = productos.filter((p) => !texto || p.nombre.toLowerCase().includes(texto));
  const sinReceta = productos.filter((p) => !recetaDe(p.id)).length;

  if (cargando) {
    return (
      <div className="flex justify-center py-16 text-slate-400">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {sinReceta === 0
            ? "Todos los productos tienen receta."
            : `${sinReceta} ${sinReceta === 1 ? "producto no tiene" : "productos no tienen"} receta: al venderlos no se descuenta nada.`}
        </p>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar producto"
            aria-label="Buscar producto"
            className="rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-4 py-2">Producto</th>
              <th className="px-4 py-2">Receta</th>
              <th className="px-4 py-2 text-right">Costo</th>
              <th className="px-4 py-2 text-right">Ganancia</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibles.map((p) => {
              const receta = recetaDe(p.id);
              const margen = receta ? margenDe(p.precio, receta.costo) : null;
              return (
                <tr key={p.id}>
                  <td className="px-4 py-2.5">
                    <span className="font-semibold text-slate-800">{p.nombre}</span>
                    <span className="block text-xs text-slate-400">
                      {p.categoria} · {formatoPesos(p.precio)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {receta ? (
                      receta.ingredientes.map((i) => `${formatoCantidad(i.cantidad)} ${i.unidad} ${i.nombre}`).join(", ")
                    ) : (
                      <span className="text-slate-300">Sin receta</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{receta ? formatoPesos(Math.round(receta.costo)) : "—"}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {margen ? `${formatoPesos(Math.round(margen.ganancia))} (${margen.porcentaje}%)` : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() => setEditando(p)}
                      aria-label={`${receta ? "Editar" : "Crear"} receta de ${p.nombre}`}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {receta ? "Editar" : "Crear receta"}
                    </button>
                  </td>
                </tr>
              );
            })}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No hay productos que coincidan.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editando && (
        <ModalReceta
          producto={editando}
          receta={recetaDe(editando.id)}
          insumos={insumos}
          onCerrar={() => setEditando(null)}
          onGuardado={(mensaje) => {
            setEditando(null);
            onAviso(mensaje);
            cargar();
          }}
        />
      )}
    </div>
  );
}

export default PestanaRecetas;
