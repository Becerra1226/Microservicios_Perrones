import { useState, useEffect, useCallback } from "react";
import { Loader2, Plus } from "lucide-react";
import Modal from "../Modal";
import {
  obtenerGastosFijos,
  obtenerCategorias,
  crearGastoFijo,
  actualizarGastoFijo,
  cambiarValorGastoFijo,
  terminarGastoFijo,
  borrarGastoFijo,
} from "../../../API/gastosApi";
import { formatoPesos, mensajeDe, fechaLocal } from "../../../utils/formato";
import { etiquetaFecha, NOMBRE_PERIODICIDAD } from "../../../utils/gastos";

const campo = "block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const botonPrincipal =
  "cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50";
const botonSecundario =
  "cursor-pointer rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const botonChico =
  "cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50";

const Etiqueta = ({ texto, ayuda, children }) => (
  <label className="block space-y-1">
    <span className="text-sm font-semibold text-slate-700">{texto}</span>
    {children}
    {ayuda && <span className="block text-xs text-slate-400">{ayuda}</span>}
  </label>
);

const Pie = ({ onCerrar, ocupado, listo, texto }) => (
  <div className="flex justify-end gap-2 pt-1">
    <button type="button" onClick={onCerrar} disabled={ocupado} className={botonSecundario}>
      Cancelar
    </button>
    <button type="submit" disabled={ocupado || !listo} className={botonPrincipal}>
      {ocupado ? "Guardando..." : texto}
    </button>
  </div>
);

const MensajeError = ({ texto }) =>
  texto ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{texto}</div> : null;

// Corre lo que guarda una ventana: maneja el "guardando" y el error
function useEnvio(accion, alTerminar) {
  const [estado, setEstado] = useState({ ocupado: false, error: "" });
  const enviar = async (evento) => {
    evento.preventDefault();
    if (estado.ocupado) return;
    setEstado({ ocupado: true, error: "" });
    try {
      alTerminar(await accion());
    } catch (err) {
      setEstado({ ocupado: false, error: mensajeDe(err) });
    }
  };
  return [estado, enviar];
}

const soloDigitos = (texto) => texto.replace(/\D/g, "");

function SelectorCategoria({ categorias, valor, onCambio, ayuda }) {
  return (
    <Etiqueta texto="Categoría" ayuda={ayuda}>
      <select value={valor} onChange={(e) => onCambio(e.target.value)} className={campo}>
        <option value="">Sin categoría</option>
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
    </Etiqueta>
  );
}

// ---------- Nuevo gasto fijo ----------
function ModalNuevo({ categorias, onCerrar, onGuardado }) {
  const [nombre, setNombre] = useState("");
  const [valor, setValor] = useState("");
  const [periodicidad, setPeriodicidad] = useState("MENSUAL");
  const [categoria, setCategoria] = useState("");
  const [desde, setDesde] = useState(() => fechaLocal());

  const [{ ocupado, error }, enviar] = useEnvio(
    () =>
      crearGastoFijo({
        nombre,
        valor: Number(valor),
        periodicidad,
        desde,
        ...(categoria ? { categoria_id: Number(categoria) } : {}),
      }),
    (creado) => onGuardado(`"${creado.nombre}" quedó como gasto fijo.`),
  );

  return (
    <Modal titulo="Nuevo gasto fijo" onCerrar={onCerrar} ocupado={ocupado} ancho="max-w-md">
      <form onSubmit={enviar} className="space-y-3">
        <Etiqueta texto="¿Qué es?">
          <input type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} placeholder="Por ejemplo: Arriendo del local" autoFocus className={campo} />
        </Etiqueta>
        <div className="grid grid-cols-2 gap-3">
          <Etiqueta texto="Valor" ayuda={valor ? `= ${formatoPesos(Number(valor))}` : undefined}>
            <input type="text" inputMode="numeric" value={valor} onChange={(e) => setValor(soloDigitos(e.target.value))} placeholder="1200000" className={campo} />
          </Etiqueta>
          <Etiqueta texto="Se paga">
            <select value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value)} className={campo}>
              <option value="MENSUAL">Cada mes</option>
              <option value="SEMANAL">Cada semana</option>
            </select>
          </Etiqueta>
        </div>
        <SelectorCategoria categorias={categorias} valor={categoria} onCambio={setCategoria} />
        <Etiqueta texto="Empieza a contar desde" ayuda="Los reportes lo reparten por días desde esta fecha.">
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} required className={campo} />
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={nombre.trim().length >= 3 && Number(valor) > 0 && !!desde} texto="Guardar gasto fijo" />
      </form>
    </Modal>
  );
}

// ---------- Cambiar el valor desde una fecha ----------
function ModalValor({ gasto, onCerrar, onGuardado }) {
  const [valor, setValor] = useState("");
  const [desde, setDesde] = useState(() => fechaLocal());

  const [{ ocupado, error }, enviar] = useEnvio(
    () => cambiarValorGastoFijo(gasto.id, Number(valor), desde),
    () => onGuardado(`"${gasto.nombre}" ahora vale ${formatoPesos(Number(valor))} desde el ${etiquetaFecha(desde)}.`),
  );

  return (
    <Modal titulo={`Cambiar el valor de ${gasto.nombre}`} onCerrar={onCerrar} ocupado={ocupado} ancho="max-w-sm">
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">
          Hoy vale {formatoPesos(gasto.valor)} {NOMBRE_PERIODICIDAD[gasto.periodicidad]}. Lo anterior no se cambia: los reportes de antes siguen igual.
        </p>
        <Etiqueta texto="Valor nuevo" ayuda={valor ? `= ${formatoPesos(Number(valor))}` : undefined}>
          <input type="text" inputMode="numeric" value={valor} onChange={(e) => setValor(soloDigitos(e.target.value))} autoFocus className={campo} />
        </Etiqueta>
        <Etiqueta texto="Rige desde">
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} required className={campo} />
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={Number(valor) > 0 && !!desde} texto="Cambiar valor" />
      </form>
    </Modal>
  );
}

// ---------- Dejar de contar un gasto ----------
function ModalTerminar({ gasto, onCerrar, onGuardado }) {
  const [hasta, setHasta] = useState(() => fechaLocal());

  const [{ ocupado, error }, enviar] = useEnvio(
    () => terminarGastoFijo(gasto.id, hasta),
    () => onGuardado(`"${gasto.nombre}" deja de contarse después del ${etiquetaFecha(hasta)}.`),
  );

  return (
    <Modal titulo={`Terminar ${gasto.nombre}`} onCerrar={onCerrar} ocupado={ocupado} ancho="max-w-sm">
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">El gasto sigue en los reportes de antes; solo deja de contarse después de esta fecha.</p>
        <Etiqueta texto="Último día que se cuenta">
          <input type="date" value={hasta} min={gasto.desde} onChange={(e) => setHasta(e.target.value)} required className={campo} />
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={!!hasta} texto="Terminar" />
      </form>
    </Modal>
  );
}

// ---------- Editar nombre y categoría (y borrar si fue un error) ----------
function ModalEditar({ gasto, categorias, onCerrar, onGuardado }) {
  const [nombre, setNombre] = useState(gasto.nombre);
  const [categoria, setCategoria] = useState(gasto.categoria_id ? String(gasto.categoria_id) : "");
  const [confirmando, setConfirmando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [errorBorrar, setErrorBorrar] = useState("");

  const [{ ocupado, error }, enviar] = useEnvio(
    () => actualizarGastoFijo(gasto.id, { nombre, categoria_id: categoria ? Number(categoria) : null }),
    () => onGuardado(`"${nombre.trim()}" actualizado.`),
  );

  const borrar = async () => {
    setBorrando(true);
    setErrorBorrar("");
    try {
      await borrarGastoFijo(gasto.id);
      onGuardado(`"${gasto.nombre}" se borró.`);
    } catch (err) {
      setErrorBorrar(mensajeDe(err));
      setBorrando(false);
    }
  };

  return (
    <Modal titulo={`Editar ${gasto.nombre}`} onCerrar={onCerrar} ocupado={ocupado || borrando} ancho="max-w-md">
      <form onSubmit={enviar} className="space-y-3">
        <Etiqueta texto="Nombre">
          <input type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} className={campo} />
        </Etiqueta>
        <SelectorCategoria categorias={categorias} valor={categoria} onCambio={setCategoria} />
        <MensajeError texto={error || errorBorrar} />
        <Pie onCerrar={onCerrar} ocupado={ocupado || borrando} listo={nombre.trim().length >= 3} texto="Guardar" />
      </form>
      <div className="mt-4 border-t border-slate-100 pt-3 text-sm">
        {!confirmando ? (
          <button type="button" onClick={() => setConfirmando(true)} className="cursor-pointer text-slate-500 underline hover:text-red-700">
            Borrar este gasto fijo
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-slate-600">
              Borrarlo lo quita también de los reportes pasados. Hazlo solo si lo creaste por error; si ya no se paga, usa Terminar.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={borrar} disabled={borrando} className="cursor-pointer rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
                {borrando ? "Borrando..." : "Sí, borrarlo"}
              </button>
              <button type="button" onClick={() => setConfirmando(false)} disabled={borrando} className={botonChico}>
                No
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function estadoDe(g, hoy) {
  if (g.desde > hoy) return `Empieza el ${etiquetaFecha(g.desde)}`;
  if (g.hasta !== null && g.hasta < hoy) return `Terminó el ${etiquetaFecha(g.hasta)}`;
  if (g.hasta !== null) return `Se cuenta hasta el ${etiquetaFecha(g.hasta)}`;
  return `Desde el ${etiquetaFecha(g.desde)}`;
}

// Cuánto suman al mes los gastos que hoy están vigentes (los semanales cuentan 52 semanas entre 12 meses)
const equivalenteAlMes = (lista) =>
  Math.round(lista.reduce((suma, g) => suma + (g.periodicidad === "SEMANAL" ? (g.valor * 52) / 12 : g.valor), 0));

// Arriendo, nómina, servicios...: lo que se paga siempre aunque no se venda. Se definen una vez y los
// reportes lo reparten por días; no tocan la caja de ningún turno.
function GastosFijos() {
  const [estado, setEstado] = useState({ cargando: true, error: "", lista: [], hoy: "", categorias: [] });
  const [ventana, setVentana] = useState(null);
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(async () => {
    try {
      const [fijos, categorias] = await Promise.all([obtenerGastosFijos(), obtenerCategorias()]);
      setEstado({ cargando: false, error: "", lista: fijos.lista, hoy: fijos.hoy, categorias });
    } catch (err) {
      setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [cargar]);

  const guardado = (mensaje) => {
    setVentana(null);
    setAviso(mensaje);
    cargar();
  };

  const { cargando, error, lista, hoy, categorias } = estado;
  if (cargando) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const vigentes = lista.filter((g) => g.vigente);

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-lg text-sm text-slate-500">
          Lo que se paga todos los meses o todas las semanas. Los reportes lo reparten por días y no afecta la caja de ningún turno.
        </p>
        <button
          type="button"
          onClick={() => setVentana({ tipo: "nuevo" })}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-bold text-white hover:bg-slate-700"
        >
          <Plus className="h-4 w-4" />
          Nuevo gasto fijo
        </button>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
      {aviso && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          <span>{aviso}</span>
          <button type="button" onClick={() => setAviso("")} aria-label="Cerrar aviso" className="cursor-pointer font-bold">
            ✕
          </button>
        </div>
      )}

      {lista.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h3 className="text-lg font-bold text-slate-900">Todavía no hay gastos fijos</h3>
          <p className="text-sm text-slate-500">Empieza con el arriendo, la nómina o los servicios, y las estadísticas los incluirán solas.</p>
          <button type="button" onClick={() => setVentana({ tipo: "nuevo" })} className={botonPrincipal}>
            Crear el primero
          </button>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {lista.map((g) => {
              const activo = g.vigente || g.desde > hoy;
              return (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className={`truncate font-semibold ${activo ? "text-slate-800" : "text-slate-400"}`}>{g.nombre}</p>
                    <p className="text-xs text-slate-400">
                      {g.categoria || "Sin categoría"} · {estadoDe(g, hoy)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-right text-sm font-bold tabular-nums ${activo ? "text-slate-900" : "text-slate-400"}`}>
                      {formatoPesos(g.valor)} <span className="font-normal text-slate-400">{NOMBRE_PERIODICIDAD[g.periodicidad]}</span>
                    </span>
                    <span className="flex gap-1.5">
                      {activo && (
                        <>
                          <button type="button" onClick={() => setVentana({ tipo: "valor", gasto: g })} className={botonChico} aria-label={`Cambiar el valor de ${g.nombre}`}>
                            Cambiar valor
                          </button>
                          <button type="button" onClick={() => setVentana({ tipo: "terminar", gasto: g })} className={botonChico} aria-label={`Terminar ${g.nombre}`}>
                            Terminar
                          </button>
                        </>
                      )}
                      <button type="button" onClick={() => setVentana({ tipo: "editar", gasto: g })} className={botonChico} aria-label={`Editar ${g.nombre}`}>
                        Editar
                      </button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          {vigentes.length > 0 && (
            <p className="text-sm text-slate-500">
              Los gastos fijos vigentes suman unos <b className="text-slate-900">{formatoPesos(equivalenteAlMes(vigentes))}</b> al mes.
            </p>
          )}
        </>
      )}

      {ventana?.tipo === "nuevo" && <ModalNuevo categorias={categorias} onCerrar={() => setVentana(null)} onGuardado={guardado} />}
      {ventana?.tipo === "valor" && <ModalValor gasto={ventana.gasto} onCerrar={() => setVentana(null)} onGuardado={guardado} />}
      {ventana?.tipo === "terminar" && <ModalTerminar gasto={ventana.gasto} onCerrar={() => setVentana(null)} onGuardado={guardado} />}
      {ventana?.tipo === "editar" && <ModalEditar gasto={ventana.gasto} categorias={categorias} onCerrar={() => setVentana(null)} onGuardado={guardado} />}
    </div>
  );
}

export default GastosFijos;
