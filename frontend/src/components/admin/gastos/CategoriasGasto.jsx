import { useState, useEffect, useCallback } from "react";
import { Loader2 } from "lucide-react";
import Modal from "../Modal";
import { obtenerCategorias, crearCategoria, actualizarCategoria } from "../../../API/gastosApi";
import { mensajeDe } from "../../../utils/formato";

const campo = "block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const botonChico = "cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50";

function ModalRenombrar({ categoria, onCerrar, onGuardado }) {
  const [nombre, setNombre] = useState(categoria.nombre);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const guardar = async (e) => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError("");
    try {
      await actualizarCategoria(categoria.id, { nombre });
      onGuardado(`Categoría renombrada a "${nombre.trim()}".`);
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <Modal titulo="Cambiar el nombre" onCerrar={onCerrar} ocupado={ocupado} ancho="max-w-sm">
      <form onSubmit={guardar} className="space-y-3">
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-slate-700">Nombre de la categoría</span>
          <input type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={50} autoFocus className={campo} />
        </label>
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCerrar} disabled={ocupado} className="cursor-pointer rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={ocupado || nombre.trim().length < 2}
            className="cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Las categorías con que se clasifican los gastos del turno. No se borran: si ya no se usa una, se
// desactiva (deja de salir al anotar gastos, pero los gastos viejos la conservan).
function CategoriasGasto() {
  const [estado, setEstado] = useState({ cargando: true, error: "", lista: [] });
  const [nueva, setNueva] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [renombrando, setRenombrando] = useState(null);

  const cargar = useCallback(async () => {
    try {
      setEstado({ cargando: false, error: "", lista: await obtenerCategorias(true) });
    } catch (err) {
      setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [cargar]);

  const agregar = async (e) => {
    e.preventDefault();
    if (ocupado || nueva.trim().length < 2) return;
    setOcupado(true);
    setAviso("");
    try {
      const creada = await crearCategoria(nueva);
      setNueva("");
      setAviso(creada.reactivada ? `"${creada.nombre}" ya existía desactivada y se volvió a activar.` : `Categoría "${creada.nombre}" creada.`);
      await cargar();
    } catch (err) {
      setEstado((a) => ({ ...a, error: mensajeDe(err) }));
    } finally {
      setOcupado(false);
    }
  };

  const cambiarActiva = async (categoria) => {
    setOcupado(true);
    setAviso("");
    try {
      await actualizarCategoria(categoria.id, { activa: !categoria.activa });
      await cargar();
    } catch (err) {
      setEstado((a) => ({ ...a, error: mensajeDe(err) }));
    } finally {
      setOcupado(false);
    }
  };

  const { cargando, error, lista } = estado;
  if (cargando) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-xl space-y-4">
      <p className="text-sm text-slate-500">
        Los cajeros eligen una de estas categorías al anotar un gasto del turno. Las estadísticas se agrupan por ellas.
      </p>

      <form onSubmit={agregar} className="flex gap-2">
        <input
          type="text"
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
          maxLength={50}
          placeholder="Nueva categoría (por ejemplo: Publicidad)"
          aria-label="Nueva categoría"
          className={campo}
        />
        <button
          type="submit"
          disabled={ocupado || nueva.trim().length < 2}
          className="shrink-0 cursor-pointer rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Agregar
        </button>
      </form>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
      {aviso && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {aviso}
        </div>
      )}

      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {lista.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className={`min-w-0 truncate text-sm font-medium ${c.activa ? "text-slate-800" : "text-slate-400"}`}>
              {c.nombre}
              {!c.activa && <span className="ml-2 text-xs font-normal">desactivada</span>}
            </span>
            <span className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => setRenombrando(c)} disabled={ocupado} className={botonChico} aria-label={`Cambiar el nombre de ${c.nombre}`}>
                Renombrar
              </button>
              <button type="button" onClick={() => cambiarActiva(c)} disabled={ocupado} className={botonChico} aria-label={`${c.activa ? "Desactivar" : "Activar"} ${c.nombre}`}>
                {c.activa ? "Desactivar" : "Activar"}
              </button>
            </span>
          </li>
        ))}
      </ul>

      {renombrando && (
        <ModalRenombrar
          categoria={renombrando}
          onCerrar={() => setRenombrando(null)}
          onGuardado={(mensaje) => {
            setRenombrando(null);
            setAviso(mensaje);
            cargar();
          }}
        />
      )}
    </div>
  );
}

export default CategoriasGasto;
