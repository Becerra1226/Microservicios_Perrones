import { useState, useEffect, useCallback } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import SelectorDeRango from "./SelectorDeRango";
import { listarAuditoria, listarUsuarios } from "../../API/usuariosApi";
import {
  GRUPOS_AUDITORIA,
  REGISTROS_POR_PAGINA,
  etiquetaDeAccion,
  esAccionSensible,
  fechaHoraAuditoria,
} from "../../utils/auditoria";
import { mensajeDe } from "../../utils/formato";

const campo = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

// Una acción del registro: qué fue, el detalle, quién y cuándo
function Registro({ a }) {
  const sensible = esAccionSensible(a.accion);
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="flex items-center gap-2 font-semibold text-slate-900">
          {sensible && (
            <span
              title="Acción sensible: toca dinero, borra algo o cambia accesos"
              className="inline-block h-2 w-2 rounded-full bg-amber-500"
            />
          )}
          {etiquetaDeAccion(a.accion)}
        </span>
        <span className="text-xs text-slate-500">{fechaHoraAuditoria(a.fecha)}</span>
      </div>
      {a.detalle && <p className="mt-0.5 break-words text-slate-700">{a.detalle}</p>}
      <p className="mt-0.5 text-xs text-slate-500">
        {a.usuario_nombre || "Sistema"}
        {a.rol ? ` (${a.rol.toLowerCase()})` : ""}
        {a.entidad && a.entidad_id ? ` · ${a.entidad} ${a.entidad_id}` : ""}
        {a.ip ? ` · ${a.ip}` : ""}
      </p>
    </li>
  );
}

// Registro de auditoría (solo ADMIN): quién hizo qué y cuándo. Solo se agrega: desde el sistema
// no se puede editar ni borrar nada de aquí.
function AdminAuditoria() {
  const [rango, setRango] = useState(null); // { desde, hasta }
  const [usuarioId, setUsuarioId] = useState("");
  const [accion, setAccion] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [textoBusqueda, setTextoBusqueda] = useState(""); // lo que se está escribiendo
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [usuarios, setUsuarios] = useState([]);

  // Para el filtro por persona
  useEffect(() => {
    let activo = true;
    listarUsuarios()
      .then((lista) => activo && setUsuarios(Array.isArray(lista) ? lista : []))
      .catch(() => {}); // sin la lista, el filtro por persona simplemente no tiene opciones
    return () => {
      activo = false;
    };
  }, []);

  const consultarRango = useCallback((desde, hasta) => {
    setRango({ desde, hasta });
    setPagina(1);
  }, []);

  const cargar = useCallback(async () => {
    if (!rango) return;
    setCargando(true);
    setError("");
    try {
      setDatos(
        await listarAuditoria({
          desde: rango.desde,
          hasta: rango.hasta,
          usuario_id: usuarioId,
          accion,
          q: busqueda,
          pagina,
          limite: REGISTROS_POR_PAGINA,
        }),
      );
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, [rango, usuarioId, accion, busqueda, pagina]);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [cargar]);

  const cambiarFiltro = (poner) => (e) => {
    poner(e.target.value);
    setPagina(1);
  };

  const buscar = (e) => {
    e.preventDefault();
    setBusqueda(textoBusqueda.trim());
    setPagina(1);
  };

  return (
    <div className="space-y-4">
      <SelectorDeRango onConsultar={consultarRango} cargando={cargando} inicial="semana" ultimos30 />

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <label className="block text-sm font-medium text-slate-700">
          Persona
          <select value={usuarioId} onChange={cambiarFiltro(setUsuarioId)} className={campo}>
            <option value="">Todas</option>
            {usuarios.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre} {u.apellido}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Acción
          <select value={accion} onChange={cambiarFiltro(setAccion)} className={campo}>
            <option value="">Todas</option>
            {GRUPOS_AUDITORIA.map((g) => (
              <optgroup key={g.grupo} label={g.grupo}>
                {g.acciones.map((a) => (
                  <option key={a.codigo} value={a.codigo}>
                    {a.etiqueta}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <form onSubmit={buscar} className="block text-sm font-medium text-slate-700">
          <label htmlFor="busqueda-auditoria">Buscar en el detalle</label>
          <div className="mt-1 flex gap-2">
            <input
              id="busqueda-auditoria"
              type="text"
              value={textoBusqueda}
              maxLength={100}
              onChange={(e) => setTextoBusqueda(e.target.value)}
              placeholder="Motivo, producto, factura…"
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Buscar
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {!datos && !error && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {datos && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-slate-400" />
              Solo se agrega: desde el sistema no se edita ni se borra nada de aquí.
            </span>
            <span>
              {datos.total === 1 ? "1 registro" : `${datos.total} registros`}
              {cargando && " · actualizando…"}
            </span>
          </div>

          {datos.lista.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-500">
              No hay registros con esos filtros.
            </p>
          ) : (
            <ul className={`divide-y divide-slate-100 ${cargando ? "opacity-60" : ""}`}>
              {datos.lista.map((a) => (
                <Registro key={a.id} a={a} />
              ))}
            </ul>
          )}

          {datos.paginas > 1 && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm">
              <button
                type="button"
                disabled={pagina <= 1 || cargando}
                onClick={() => setPagina((p) => p - 1)}
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Anterior
              </button>
              <span className="text-slate-600">
                Página {datos.pagina} de {datos.paginas}
              </span>
              <button
                type="button"
                disabled={pagina >= datos.paginas || cargando}
                onClick={() => setPagina((p) => p + 1)}
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default AdminAuditoria;
