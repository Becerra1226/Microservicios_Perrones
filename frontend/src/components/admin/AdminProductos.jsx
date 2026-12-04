import { useState, useEffect, useCallback } from "react";
import { Loader2, Plus, Pencil, Trash2, Package, Search } from "lucide-react";
import {
  obtenerProductos,
  crearProducto,
  actualizarProducto,
  eliminarProducto,
} from "../../API/productosApi";
import { CATEGORIAS } from "../../utils/categorias";
import { formatoPesos, mensajeDe, estaDisponible } from "../../utils/formato";
import Modal from "./Modal";

const FORMULARIO_VACIO = {
  nombre: "",
  categoria: CATEGORIAS[0],
  precio: "",
  descripcion: "",
  imagen: "",
  disponible: true,
};

function AdminProductos() {
  const [productos, setProductos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [categoria, setCategoria] = useState("Todas");
  const [busqueda, setBusqueda] = useState("");

  // Ventana abierta: { tipo: "formulario", producto } (producto null = nuevo) o { tipo: "borrar", producto }
  const [ventana, setVentana] = useState(null);
  const [formulario, setFormulario] = useState(FORMULARIO_VACIO);
  const [errorVentana, setErrorVentana] = useState("");
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setProductos(await obtenerProductos());
      setError("");
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(cargar, 0);
    return () => clearTimeout(primeraCarga);
  }, [cargar]);

  const abrirFormulario = (producto) => {
    setFormulario(
      producto
        ? {
            nombre: producto.nombre,
            categoria: producto.categoria,
            precio: String(Math.round(Number(producto.precio))),
            descripcion: producto.descripcion || "",
            imagen: producto.imagen || "",
            disponible: estaDisponible(producto),
          }
        : FORMULARIO_VACIO,
    );
    setErrorVentana("");
    setVentana({ tipo: "formulario", producto });
  };

  const cambiarCampo = (campo, valor) =>
    setFormulario((actual) => ({ ...actual, [campo]: valor }));

  const guardar = async (evento) => {
    evento.preventDefault();
    if (guardando) return;

    const datos = {
      nombre: formulario.nombre.trim(),
      categoria: formulario.categoria,
      precio: formulario.precio.trim(),
      descripcion: formulario.descripcion.trim(),
      imagen: formulario.imagen.trim(),
      disponible: formulario.disponible,
    };

    setGuardando(true);
    setErrorVentana("");
    try {
      if (ventana.producto) {
        await actualizarProducto(ventana.producto.id, datos);
      } else {
        await crearProducto(datos);
      }
      setVentana(null);
      await cargar();
    } catch (err) {
      setErrorVentana(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  };

  // Agotar o reactivar sin abrir el formulario
  const cambiarDisponibilidad = async (producto) => {
    setError("");
    try {
      await actualizarProducto(producto.id, {
        disponible: !estaDisponible(producto),
      });
      await cargar();
    } catch (err) {
      setError(mensajeDe(err));
    }
  };

  const borrar = async () => {
    if (guardando) return;
    setGuardando(true);
    setErrorVentana("");
    try {
      await eliminarProducto(ventana.producto.id);
      setVentana(null);
      await cargar();
    } catch (err) {
      setErrorVentana(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) {
    return (
      <div className="flex justify-center py-20 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const texto = busqueda.trim().toLowerCase();
  const visibles = productos
    .filter((p) => categoria === "Todas" || p.categoria === categoria)
    .filter((p) => texto === "" || p.nombre.toLowerCase().includes(texto));
  const agotados = productos.filter((p) => !estaDisponible(p)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {productos.length} productos
          {agotados > 0 && ` · ${agotados} agotados`}
        </p>
        <button
          onClick={() => abrirFormulario(null)}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700"
        >
          <Plus className="h-4 w-4" />
          Nuevo producto
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar producto..."
            className="rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
        </div>
        <select
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          <option value="Todas">Todas las categorías</option>
          {CATEGORIAS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Producto</th>
              <th className="px-4 py-3">Categoría</th>
              <th className="px-4 py-3">Precio</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibles.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  No hay productos con ese filtro
                </td>
              </tr>
            )}
            {visibles.map((p) => {
              const disponible = estaDisponible(p);
              return (
                <tr key={p.id} className={disponible ? "" : "bg-slate-50 text-slate-400"}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {p.imagen ? (
                        <img
                          src={p.imagen}
                          alt=""
                          className="h-10 w-10 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100">
                          <Package className="h-5 w-5 text-slate-300" />
                        </div>
                      )}
                      <span className="font-medium">{p.nombre}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">{p.categoria}</td>
                  <td className="px-4 py-3 font-semibold">{formatoPesos(p.precio)}</td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => cambiarDisponibilidad(p)}
                      title={disponible ? "Marcar como agotado" : "Volver a vender"}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold ${
                        disponible
                          ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                          : "bg-red-100 text-red-700 hover:bg-red-200"
                      }`}
                    >
                      {disponible ? "Disponible" : "Agotado"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        onClick={() => abrirFormulario(p)}
                        title="Editar"
                        className="cursor-pointer rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => {
                          setErrorVentana("");
                          setVentana({ tipo: "borrar", producto: p });
                        }}
                        title="Eliminar"
                        className="cursor-pointer rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {ventana?.tipo === "formulario" && (
        <Modal
          titulo={ventana.producto ? "Editar producto" : "Nuevo producto"}
          onCerrar={() => setVentana(null)}
          ocupado={guardando}
        >
          <form onSubmit={guardar} className="space-y-4">
            {errorVentana && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {errorVentana}
              </div>
            )}

            <label className="block text-sm font-medium text-slate-700">
              Nombre
              <input
                value={formulario.nombre}
                onChange={(e) => cambiarCampo("nombre", e.target.value)}
                maxLength={50}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-slate-700">
                Categoría
                <select
                  value={formulario.categoria}
                  onChange={(e) => cambiarCampo("categoria", e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {CATEGORIAS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Precio (pesos)
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={formulario.precio}
                  onChange={(e) => cambiarCampo("precio", e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
              </label>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              Descripción
              <textarea
                value={formulario.descripcion}
                onChange={(e) => cambiarCampo("descripcion", e.target.value)}
                rows={3}
                maxLength={1000}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
              />
            </label>

            <label className="block text-sm font-medium text-slate-700">
              Imagen (enlace)
              <input
                value={formulario.imagen}
                onChange={(e) => cambiarCampo("imagen", e.target.value)}
                maxLength={300}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
              />
            </label>
            {formulario.imagen.trim() !== "" && (
              <img
                src={formulario.imagen.trim()}
                alt="Vista previa"
                className="h-24 w-24 rounded-lg border border-slate-200 object-cover"
              />
            )}

            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={formulario.disponible}
                onChange={(e) => cambiarCampo("disponible", e.target.checked)}
                className="h-4 w-4"
              />
              Disponible para la venta
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVentana(null)}
                disabled={guardando}
                className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar
              </button>
            </div>
          </form>
        </Modal>
      )}

      {ventana?.tipo === "borrar" && (
        <Modal
          titulo="Eliminar producto"
          onCerrar={() => setVentana(null)}
          ocupado={guardando}
          ancho="max-w-md"
        >
          <div className="space-y-4 text-sm text-slate-600">
            {errorVentana && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                {errorVentana}
              </div>
            )}
            <p>
              ¿Eliminar <span className="font-bold text-slate-900">{ventana.producto.nombre}</span>{" "}
              del catálogo? Los pedidos y facturas anteriores no se alteran. Si solo quieres dejar
              de venderlo por ahora, márcalo como agotado.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setVentana(null)}
                disabled={guardando}
                className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                onClick={borrar}
                disabled={guardando}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-red-600 px-5 py-2 font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                Sí, eliminar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default AdminProductos;
