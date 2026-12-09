import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import Modal from "../admin/Modal";
import {
  crearInsumo,
  actualizarInsumo,
  eliminarInsumo,
  registrarEntrada,
  registrarMerma,
  registrarProduccion,
  registrarConteo,
  obtenerHistorial,
  anularIngreso,
} from "../../API/inventarioApi";
import { obtenerTurnoActual } from "../../API/turnosApi";
import { formatoPesos, mensajeDe } from "../../utils/formato";
import { formatoCantidad, leerCantidad, soloCantidad, NOMBRES_MOVIMIENTO } from "../../utils/inventario";

const campo = "block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50";
const botonPrincipal =
  "cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50";
const botonSecundario =
  "cursor-pointer rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

const Etiqueta = ({ texto, ayuda, children }) => (
  <label className="block space-y-1">
    <span className="text-sm font-semibold text-slate-700">{texto}</span>
    {children}
    {ayuda && <span className="block text-xs text-slate-400">{ayuda}</span>}
  </label>
);

const MensajeError = ({ texto }) =>
  texto ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{texto}</div> : null;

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

// Corre una acción que guarda algo: maneja el "guardando", el error y el cierre.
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

// ---------- Nuevo insumo ----------
export function ModalNuevoInsumo({ onCerrar, onGuardado }) {
  const [v, setV] = useState({ nombre: "", unidad: "", tipo: "COMPRADO", minimo: "" });
  const cambiar = (k) => (e) => setV((a) => ({ ...a, [k]: e.target.value }));
  const minimo = v.minimo === "" ? 0 : leerCantidad(v.minimo);
  const listo = v.nombre.trim().length > 0 && v.unidad.trim().length > 0 && !Number.isNaN(minimo);

  const [{ ocupado, error }, enviar] = useEnvio(
    () => crearInsumo({ nombre: v.nombre, unidad: v.unidad, tipo: v.tipo, minimo: v.minimo === "" ? 0 : v.minimo }),
    (insumo) => onGuardado(`Insumo creado: ${insumo.nombre}`),
  );

  return (
    <Modal titulo="Nuevo insumo" onCerrar={onCerrar} ocupado={ocupado}>
      <form onSubmit={enviar} className="space-y-3">
        <Etiqueta texto="Nombre" ayuda="Por ejemplo: Carne cruda, Bolsa de carne 150 g, Pan, Queso">
          <input value={v.nombre} onChange={cambiar("nombre")} maxLength={80} className={campo} autoFocus />
        </Etiqueta>
        <div className="grid grid-cols-2 gap-3">
          <Etiqueta texto="Unidad" ayuda="kg, litro, unidad, bolsa...">
            <input value={v.unidad} onChange={cambiar("unidad")} maxLength={20} list="unidades" className={campo} />
            <datalist id="unidades">
              {["kg", "g", "litro", "unidad", "bolsa", "porción", "paquete"].map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Etiqueta>
          <Etiqueta texto="Avisar cuando quede menos de" ayuda="Déjalo vacío si no quieres aviso">
            <input
              value={v.minimo}
              onChange={(e) => setV((a) => ({ ...a, minimo: soloCantidad(e.target.value) }))}
              inputMode="decimal"
              className={campo}
            />
          </Etiqueta>
        </div>
        <Etiqueta
          texto="¿Cómo llega?"
          ayuda="'Se produce en la cocina' es para lo que sale de transformar otro insumo (por ejemplo, las bolsas de carne porcionada)."
        >
          <select value={v.tipo} onChange={cambiar("tipo")} className={campo}>
            <option value="COMPRADO">Se compra</option>
            <option value="PRODUCIDO">Se produce en la cocina</option>
          </select>
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={listo} texto="Crear insumo" />
      </form>
    </Modal>
  );
}

// ---------- Editar un insumo (y eliminarlo) ----------
// La unidad solo se cambia mientras el insumo no tenga movimientos: si no, las cantidades que ya se anotaron
// cambiarían de significado. Eliminar borra el insumo si nunca se usó; si ya tiene historial lo archiva.
export function ModalEditarInsumo({ insumo, onCerrar, onGuardado }) {
  const minimoInicial = insumo.minimo > 0 ? String(insumo.minimo).replace(".", ",") : "";
  const [v, setV] = useState({ nombre: insumo.nombre, unidad: insumo.unidad, minimo: minimoInicial });
  const [confirmando, setConfirmando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState("");
  const cambiar = (k) => (e) => setV((a) => ({ ...a, [k]: e.target.value }));

  const minimo = v.minimo === "" ? 0 : leerCantidad(v.minimo);
  const cambios = {};
  if (v.nombre.trim() !== insumo.nombre) cambios.nombre = v.nombre;
  if (v.unidad.trim() !== insumo.unidad) cambios.unidad = v.unidad;
  if (!Number.isNaN(minimo) && minimo !== insumo.minimo) cambios.minimo = minimo;
  const listo = v.nombre.trim().length > 0 && v.unidad.trim().length > 0 && !Number.isNaN(minimo) && Object.keys(cambios).length > 0;

  const [{ ocupado, error }, enviar] = useEnvio(
    () => actualizarInsumo(insumo.id, cambios),
    (guardado) => onGuardado(`Insumo actualizado: ${guardado.nombre}`),
  );

  const eliminar = async () => {
    setEliminando(true);
    setErrorEliminar("");
    try {
      const r = await eliminarInsumo(insumo.id);
      onGuardado(r.mensaje);
    } catch (err) {
      setErrorEliminar(mensajeDe(err));
      setEliminando(false);
      setConfirmando(false);
    }
  };

  return (
    <Modal titulo={`Editar ${insumo.nombre}`} onCerrar={onCerrar} ocupado={ocupado || eliminando}>
      <form onSubmit={enviar} className="space-y-3">
        <Etiqueta texto="Nombre">
          <input value={v.nombre} onChange={cambiar("nombre")} maxLength={80} className={campo} autoFocus />
        </Etiqueta>
        <div className="grid grid-cols-2 gap-3">
          <Etiqueta
            texto="Unidad"
            ayuda={insumo.tiene_movimientos ? "No se puede cambiar: ya tiene movimientos" : "kg, litro, unidad, bolsa..."}
          >
            <input
              value={v.unidad}
              onChange={cambiar("unidad")}
              maxLength={20}
              disabled={Boolean(insumo.tiene_movimientos)}
              className={campo}
            />
          </Etiqueta>
          <Etiqueta texto="Avisar cuando quede menos de" ayuda="Vacío = sin aviso">
            <input
              value={v.minimo}
              onChange={(e) => setV((a) => ({ ...a, minimo: soloCantidad(e.target.value) }))}
              inputMode="decimal"
              className={campo}
            />
          </Etiqueta>
        </div>
        <p className="text-xs text-slate-400">
          {insumo.tipo === "PRODUCIDO" ? "Se produce en la cocina" : "Se compra"}. Lo que hay ({formatoCantidad(insumo.stock)} {insumo.unidad}) se
          corrige con un conteo, no desde aquí.
        </p>
        <MensajeError texto={error || errorEliminar} />
        <Pie onCerrar={onCerrar} ocupado={ocupado || eliminando} listo={listo} texto="Guardar cambios" />
      </form>
      <div className="mt-4 border-t border-slate-100 pt-3 text-sm">
        {!confirmando ? (
          <button type="button" onClick={() => setConfirmando(true)} className="cursor-pointer text-slate-500 underline hover:text-red-700">
            Eliminar este insumo
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-slate-600">
              {insumo.tiene_movimientos
                ? `Ya tiene historial, así que no se borra: se archiva. Sale de las existencias y de los conteos, pero su historial se conserva y lo restauras desde "Ver archivados".${
                    insumo.stock > 0 ? ` Lo que hay (${formatoCantidad(insumo.stock)} ${insumo.unidad}) dejará de contarse.` : ""
                  }`
                : "Se borra del todo. Hazlo solo si lo creaste por error."}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={eliminar}
                disabled={eliminando}
                className="cursor-pointer rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {eliminando ? "Eliminando..." : insumo.tiene_movimientos ? "Sí, archivarlo" : "Sí, eliminarlo"}
              </button>
              <button type="button" onClick={() => setConfirmando(false)} disabled={eliminando} className={botonSecundario + " !px-3 !py-1.5 text-xs"}>
                No
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------- Dar ingreso (compra) ----------
// Cómo se pagó: de ahí sale el gasto. Todo lo que tiene valor queda como gasto; si salió de la caja
// (o se pagó con tarjeta / transferencia) cuenta en el turno abierto, y si no, queda sin turno.
const FORMAS_DE_PAGO = [
  { clave: "CAJA", nombre: "Efectivo de la caja" },
  { clave: "TARJETA", nombre: "Tarjeta" },
  { clave: "TRANSFERENCIA", nombre: "Transferencia" },
  { clave: "FUERA_DE_CAJA", nombre: "No salió de la caja", ayuda: "Lo pagó el jefe o ya venía pago" },
];

function textoDeGasto(pago, turnoAbierto) {
  if (pago === "CAJA") {
    return turnoAbierto === false
      ? "No tienes un turno abierto: quedará como gasto sin turno y no cambiará ninguna caja."
      : "Se anota como gasto de tu turno y baja el efectivo esperado de la caja.";
  }
  if (pago === "TARJETA" || pago === "TRANSFERENCIA") {
    return turnoAbierto === false
      ? "No tienes un turno abierto: quedará como gasto sin turno y no cambiará ninguna caja."
      : "Se anota como gasto de tu turno; no cambia el efectivo de la caja.";
  }
  return "Queda como gasto fuera de la caja: cuenta en Ventas y gastos pero no cambia el cuadre de ningún turno.";
}

export function ModalEntrada({ insumo, onCerrar, onGuardado }) {
  const [cantidad, setCantidad] = useState("");
  const [costo, setCosto] = useState("");
  const [nota, setNota] = useState("");
  const [pago, setPago] = useState("CAJA");
  // undefined = consultando o no se pudo saber, null = sin turno abierto, objeto = turno abierto
  const [turno, setTurno] = useState(undefined);
  const n = leerCantidad(cantidad);
  const fueraDeCaja = pago === "FUERA_DE_CAJA";
  const sinTurno = turno === null;
  const costoNum = costo === "" ? null : Number(costo);
  // El costo es obligatorio salvo con "No salió de la caja" y un turno abierto
  const costoOk = costoNum === null ? fueraDeCaja && !sinTurno : costoNum > 0;
  const listo = !Number.isNaN(n) && n > 0 && costoOk;

  useEffect(() => {
    let vivo = true;
    obtenerTurnoActual()
      .then((t) => {
        if (!vivo) return;
        setTurno(t || null);
        // Sin turno no hay caja de donde salga el dinero
        if (!t) setPago("FUERA_DE_CAJA");
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  const [{ ocupado, error }, enviar] = useEnvio(
    () =>
      registrarEntrada({
        insumo_id: insumo.id,
        cantidad,
        pago,
        costo_total: costo === "" ? undefined : costo,
        nota: nota || undefined,
      }),
    (r) => {
      const base = `Ingresaron ${formatoCantidad(n)} ${insumo.unidad} de ${insumo.nombre}. Ahora hay ${formatoCantidad(r.despues)}.`;
      const g = r.gasto || {};
      let gasto = "";
      if (g.estado === "TURNO") gasto = " Quedó como gasto de tu turno.";
      else if (g.estado === "SIN_TURNO") gasto = g.aviso ? ` ${g.aviso}` : " Quedó como gasto fuera de la caja.";
      else if (g.estado === "ERROR") gasto = ` ${g.aviso}`;
      else if (g.estado === "NINGUNO") gasto = " No se anotó ningún gasto y el costo del insumo no cambió.";
      onGuardado(base + gasto);
    },
  );

  return (
    <Modal titulo={`Dar ingreso: ${insumo.nombre}`} onCerrar={onCerrar} ocupado={ocupado}>
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">
          Ahora hay {formatoCantidad(insumo.stock)} {insumo.unidad}.
        </p>
        <Etiqueta texto={`¿Cuánto llegó? (${insumo.unidad})`}>
          <input
            value={cantidad}
            onChange={(e) => setCantidad(soloCantidad(e.target.value))}
            inputMode="decimal"
            className={campo}
            autoFocus
            aria-label="Cantidad que llegó"
          />
        </Etiqueta>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-semibold text-slate-700">¿Cómo se pagó?</legend>
          {FORMAS_DE_PAGO.map((f) => (
            <label key={f.clave} className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                name="pago-entrada"
                value={f.clave}
                checked={pago === f.clave}
                onChange={() => setPago(f.clave)}
                className="mt-0.5"
              />
              <span>
                {f.nombre}
                {f.ayuda && <span className="block text-xs text-slate-400">{f.ayuda}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <Etiqueta
          texto={fueraDeCaja ? "¿Cuánto costó? (opcional)" : "¿Cuánto pagaste en total?"}
          ayuda={
            fueraDeCaja
              ? sinTurno
                ? "No hay un turno abierto: escribe cuánto costó para que la compra quede anotada como gasto."
                : "Si lo sabes, ponlo: cuenta como gasto y sirve para el costo de cada plato. Vacío (por ejemplo si fue un regalo): el costo del insumo no cambia y no se anota gasto."
              : "Cuenta como gasto y sirve para calcular el costo de cada plato."
          }
        >
          <input
            value={costo}
            onChange={(e) => setCosto(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            className={campo}
            aria-label="Costo total"
          />
        </Etiqueta>
        {costoNum > 0 && n > 0 && (
          <p className="text-sm text-slate-400">= {formatoPesos(Math.round(costoNum / n))} por {insumo.unidad}</p>
        )}
        {(costoNum > 0 || !fueraDeCaja) && <p className="text-xs text-slate-500">{textoDeGasto(pago, !sinTurno)}</p>}
        <Etiqueta texto="Nota (opcional)" ayuda="Proveedor, factura...">
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={255} className={campo} />
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={listo} texto="Dar ingreso" />
      </form>
    </Modal>
  );
}

// ---------- Merma ----------
export function ModalMerma({ insumo, onCerrar, onGuardado }) {
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState("");
  const n = leerCantidad(cantidad);
  const listo = !Number.isNaN(n) && n > 0 && motivo.trim().length >= 3;

  const [{ ocupado, error }, enviar] = useEnvio(
    () => registrarMerma({ insumo_id: insumo.id, cantidad, motivo }),
    (r) => onGuardado(`Merma anotada: ${formatoCantidad(n)} ${insumo.unidad} de ${insumo.nombre}. Quedan ${formatoCantidad(r.despues)}.`),
  );

  return (
    <Modal titulo={`Merma: ${insumo.nombre}`} onCerrar={onCerrar} ocupado={ocupado}>
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">
          Para lo que se dañó, se cayó o se regaló. Hay {formatoCantidad(insumo.stock)} {insumo.unidad}.
        </p>
        <Etiqueta texto={`¿Cuánto se perdió? (${insumo.unidad})`}>
          <input
            value={cantidad}
            onChange={(e) => setCantidad(soloCantidad(e.target.value))}
            inputMode="decimal"
            className={campo}
            autoFocus
            aria-label="Cantidad perdida"
          />
        </Etiqueta>
        <Etiqueta texto="¿Qué pasó?">
          <input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={255}
            placeholder="Se dañó, se cayó, se venció..."
            className={campo}
            aria-label="Motivo de la merma"
          />
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={listo} texto="Anotar merma" />
      </form>
    </Modal>
  );
}

// ---------- Producción (ej: 10 kg de carne -> 60 bolsas) ----------
export function ModalProduccion({ insumos, resultadoInicial = null, onCerrar, onGuardado }) {
  const activos = insumos.filter((i) => i.activo);
  const [origenId, setOrigenId] = useState(() => {
    const comprado = activos.find((i) => i.tipo === "COMPRADO" && i.stock > 0);
    return comprado ? String(comprado.id) : "";
  });
  const [resultadoId, setResultadoId] = useState(() => {
    if (resultadoInicial) return String(resultadoInicial);
    const producido = activos.find((i) => i.tipo === "PRODUCIDO");
    return producido ? String(producido.id) : "";
  });
  const [usada, setUsada] = useState("");
  const [obtenida, setObtenida] = useState("");
  const [peso, setPeso] = useState("");
  const [notas, setNotas] = useState("");

  const origen = activos.find((i) => String(i.id) === origenId);
  const resultado = activos.find((i) => String(i.id) === resultadoId);
  const u = leerCantidad(usada);
  const o = leerCantidad(obtenida);
  const p = peso === "" ? null : leerCantidad(peso);
  const listo =
    Boolean(origen && resultado) && origenId !== resultadoId && u > 0 && o > 0 && (p === null || (!Number.isNaN(p) && p > 0));
  const perdida = listo && p ? Math.round((u - o * p) * 10000) / 10000 : null;
  const costoPorUnidad = listo && origen ? Math.round(((u * Math.max(origen.costo_promedio, 0)) / o) * 100) / 100 : null;

  const [{ ocupado, error }, enviar] = useEnvio(
    () =>
      registrarProduccion({
        origen_id: Number(origenId),
        cantidad_usada: usada,
        resultado_id: Number(resultadoId),
        cantidad_obtenida: obtenida,
        peso_por_unidad: peso === "" ? undefined : peso,
        notas: notas || undefined,
      }),
    (r) =>
      onGuardado(
        `Producción lista: ${formatoCantidad(r.cantidad_obtenida)} ${resultado.unidad} de ${resultado.nombre}` +
          (r.perdida !== null ? ` (se perdieron ${formatoCantidad(r.perdida)} ${origen.unidad} al porcionar)` : ""),
      ),
  );

  return (
    <Modal titulo="Producción" onCerrar={onCerrar} ocupado={ocupado} ancho="max-w-xl">
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">
          Se gasta un insumo (por ejemplo, 10 kg de carne cruda) y se obtiene otro (las bolsas ya porcionadas). Lo gastado baja del
          inventario y lo producido sube.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Etiqueta texto="Se gasta">
            <select value={origenId} onChange={(e) => setOrigenId(e.target.value)} className={campo} aria-label="Insumo que se gasta">
              <option value="">Elige...</option>
              {activos.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nombre} (hay {formatoCantidad(i.stock)} {i.unidad})
                </option>
              ))}
            </select>
          </Etiqueta>
          <Etiqueta texto={`¿Cuánto? ${origen ? `(${origen.unidad})` : ""}`}>
            <input
              value={usada}
              onChange={(e) => setUsada(soloCantidad(e.target.value))}
              inputMode="decimal"
              className={campo}
              aria-label="Cantidad gastada"
            />
          </Etiqueta>
          <Etiqueta texto="Se produce">
            <select value={resultadoId} onChange={(e) => setResultadoId(e.target.value)} className={campo} aria-label="Insumo que se produce">
              <option value="">Elige...</option>
              {activos
                .filter((i) => String(i.id) !== origenId)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nombre}
                  </option>
                ))}
            </select>
          </Etiqueta>
          <Etiqueta texto={`¿Cuántas salieron? ${resultado ? `(${resultado.unidad})` : ""}`}>
            <input
              value={obtenida}
              onChange={(e) => setObtenida(soloCantidad(e.target.value))}
              inputMode="decimal"
              className={campo}
              aria-label="Cantidad producida"
            />
          </Etiqueta>
        </div>
        <Etiqueta
          texto={`¿Cuánto pesa cada una? ${origen ? `(en ${origen.unidad}, opcional)` : "(opcional)"}`}
          ayuda="Si lo pones, se calcula cuánto se perdió al porcionar. Por ejemplo, 0,15 si cada bolsa lleva 150 g."
        >
          <input
            value={peso}
            onChange={(e) => setPeso(soloCantidad(e.target.value))}
            inputMode="decimal"
            className={campo}
            aria-label="Peso por unidad"
          />
        </Etiqueta>
        {listo && (
          <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            {perdida !== null && (
              <p>
                Se perdieron <b>{formatoCantidad(perdida)} {origen.unidad}</b> al porcionar
                {u > 0 && ` (${Math.round((perdida / u) * 100)}%)`}.
              </p>
            )}
            {perdida !== null && perdida < 0 && (
              <p className="text-red-600">Las unidades pesan más de lo que se gastó: revisa los números.</p>
            )}
            {origen && origen.costo_promedio > 0 && (
              <p>
                Cada {resultado.unidad} cuesta unos <b>{formatoPesos(costoPorUnidad)}</b>.
              </p>
            )}
            {origen && u > origen.stock && (
              <p className="text-red-600">
                Solo hay {formatoCantidad(origen.stock)} {origen.unidad} de {origen.nombre}: registra primero la compra.
              </p>
            )}
          </div>
        )}
        <Etiqueta texto="Nota (opcional)">
          <input value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={255} className={campo} />
        </Etiqueta>
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={listo} texto="Registrar producción" />
      </form>
    </Modal>
  );
}

// ---------- Conteo físico ----------
export function ModalConteo({ insumos, onCerrar, onGuardado }) {
  const activos = insumos.filter((i) => i.activo);
  const [conteo, setConteo] = useState({});
  const [nota, setNota] = useState("");

  const items = activos
    .filter((i) => (conteo[i.id] ?? "") !== "" && !Number.isNaN(leerCantidad(conteo[i.id])))
    .map((i) => ({ insumo: i, contado: leerCantidad(conteo[i.id]) }));
  const hayInvalidos = activos.some((i) => (conteo[i.id] ?? "") !== "" && Number.isNaN(leerCantidad(conteo[i.id])));
  const conDiferencia = items.filter((x) => Math.abs(x.contado - x.insumo.stock) > 1e-9);

  const [{ ocupado, error }, enviar] = useEnvio(
    () =>
      registrarConteo({
        items: items.map((x) => ({ insumo_id: x.insumo.id, contado: String(x.contado) })),
        nota: nota || undefined,
      }),
    (r) => {
      const cambios = r.cambios.filter((c) => c.diferencia !== 0).length;
      onGuardado(
        cambios === 0
          ? `Conteo guardado: todo coincidía (${r.cambios.length} ${r.cambios.length === 1 ? "insumo" : "insumos"}).`
          : `Conteo guardado: se ajustaron ${cambios} ${cambios === 1 ? "insumo" : "insumos"}.`,
      );
    },
  );

  return (
    <Modal titulo="Contar el inventario" onCerrar={onCerrar} ocupado={ocupado} ancho="max-w-2xl">
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-500">
          Escribe lo que realmente hay. Los que dejes vacíos no se tocan. Al guardar, el inventario se ajusta a lo contado y la
          diferencia queda anotada con tu nombre.
        </p>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {activos.map((i) => {
            const texto = conteo[i.id] ?? "";
            const n = leerCantidad(texto);
            const dif = texto !== "" && !Number.isNaN(n) ? Math.round((n - i.stock) * 10000) / 10000 : null;
            return (
              <div key={i.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{i.nombre}</p>
                  <p className="text-xs text-slate-400">
                    En el sistema: {formatoCantidad(i.stock)} {i.unidad}
                  </p>
                </div>
                {dif !== null && dif !== 0 && (
                  <span className={`text-xs font-bold ${dif > 0 ? "text-amber-600" : "text-red-600"}`}>
                    {dif > 0 ? "+" : ""}
                    {formatoCantidad(dif)}
                  </span>
                )}
                <input
                  value={texto}
                  onChange={(e) => setConteo((a) => ({ ...a, [i.id]: soloCantidad(e.target.value) }))}
                  inputMode="decimal"
                  placeholder={i.unidad}
                  aria-label={`Contado de ${i.nombre}`}
                  className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-right text-sm font-bold"
                />
              </div>
            );
          })}
          {activos.length === 0 && <p className="p-4 text-sm text-slate-400">Todavía no hay insumos.</p>}
        </div>
        <Etiqueta texto="Nota (opcional)">
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={255} placeholder="Conteo de cierre, de la semana..." className={campo} />
        </Etiqueta>
        {hayInvalidos && <p className="text-sm text-red-600">Hay una cantidad que no es un número válido.</p>}
        {items.length > 0 && (
          <p className="text-sm text-slate-500">
            Se guardarán {items.length} {items.length === 1 ? "insumo" : "insumos"}; {conDiferencia.length} con diferencia.
          </p>
        )}
        <MensajeError texto={error} />
        <Pie onCerrar={onCerrar} ocupado={ocupado} listo={items.length > 0 && !hayInvalidos} texto="Guardar conteo" />
      </form>
    </Modal>
  );
}

// ---------- Historial de un insumo ----------
const cuando = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function ModalHistorial({ insumo, onCerrar, onCambio }) {
  const [estado, setEstado] = useState({ cargando: true, error: "", movimientos: [], stock: insumo.stock });
  const [recarga, setRecarga] = useState(0);
  const [anulando, setAnulando] = useState(null);
  const [confirmacion, setConfirmacion] = useState(null);

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      obtenerHistorial(insumo.id, { limite: 200 })
        .then((r) => activo && setEstado({ cargando: false, error: "", movimientos: r.movimientos, stock: r.insumo?.stock ?? insumo.stock }))
        .catch((err) => activo && setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err), movimientos: [] })));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [insumo.id, insumo.stock, recarga]);

  const { cargando, error, movimientos, stock } = estado;

  const anulado = (resultado) => {
    setAnulando(null);
    setConfirmacion({
      mensaje: `Ingreso anulado: se restaron ${formatoCantidad(anulando.cantidad)} ${insumo.unidad}. Quedan ${formatoCantidad(resultado.despues)} ${insumo.unidad}.${
        resultado.gasto?.estado === "QUITADO" ? " También se quitó el gasto de esa compra." : ""
      }`,
      aviso: resultado.gasto?.aviso || "",
    });
    setRecarga((n) => n + 1);
    if (onCambio) onCambio();
  };

  return (
    <>
    <Modal titulo={`Historial: ${insumo.nombre}`} onCerrar={onCerrar} ancho="max-w-3xl">
      <div className="space-y-3">
        <p className="text-sm text-slate-500">
          Ahora hay {formatoCantidad(stock)} {insumo.unidad}. Se muestran los últimos movimientos.
        </p>
        {confirmacion && (
          <div role="status" className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            <p>{confirmacion.mensaje}</p>
            {confirmacion.aviso && <p className="rounded bg-amber-50 px-2 py-1 text-amber-800">{confirmacion.aviso}</p>}
          </div>
        )}
        <MensajeError texto={error} />
        {cargando ? (
          <div className="flex justify-center py-10 text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : movimientos.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">Este insumo todavía no tiene movimientos.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-3 py-2">Cuándo</th>
                  <th className="px-3 py-2">Qué pasó</th>
                  <th className="px-3 py-2 text-right">Cantidad</th>
                  <th className="px-3 py-2 text-right">Quedó</th>
                  <th className="px-3 py-2">Quién</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movimientos.map((m) => (
                  <tr key={m.id} className={m.anulado ? "bg-slate-50/70" : ""}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{cuando(m.creado_en)}</td>
                    <td className="px-3 py-2">
                      <span className={`font-medium ${m.anulado ? "text-slate-400 line-through" : "text-slate-800"}`}>
                        {NOMBRES_MOVIMIENTO[m.tipo] || m.tipo}
                      </span>
                      {m.anulado && (
                        <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-700">Anulado</span>
                      )}
                      {m.referencia && <span className="ml-1 text-xs text-slate-400">{m.referencia}</span>}
                      {m.motivo && <span className="block text-xs text-slate-400">{m.motivo}</span>}
                      {m.tipo === "COMPRA" && m.costo_total !== null && (
                        <span className="block text-xs text-slate-400">Pagado: {formatoPesos(m.costo_total)}</span>
                      )}
                      {m.anulado && m.anulacion && (
                        <span className="block text-xs text-red-600">
                          Lo anuló {m.anulacion.usuario_nombre || "—"}, {cuando(m.anulacion.creado_en)}: {m.anulacion.motivo}
                        </span>
                      )}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums ${
                        m.anulado ? "text-slate-400 line-through" : m.cantidad < 0 ? "text-red-600" : "text-emerald-700"
                      }`}
                    >
                      {m.cantidad > 0 ? "+" : ""}
                      {formatoCantidad(m.cantidad)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-600">{formatoCantidad(m.stock_despues)}</td>
                    <td className="px-3 py-2 text-slate-500">{m.usuario_nombre || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {m.puede_anular && (
                        <button
                          type="button"
                          onClick={() => setAnulando(m)}
                          aria-label={`Anular el ingreso de ${formatoCantidad(m.cantidad)} ${insumo.unidad}`}
                          className="cursor-pointer rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Anular
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
    {anulando && <ModalAnularIngreso insumo={insumo} movimiento={anulando} stock={stock} onCerrar={() => setAnulando(null)} onAnulado={anulado} />}
    </>
  );
}

// ---------- Anular un ingreso (desde el historial) ----------
function ModalAnularIngreso({ insumo, movimiento, stock, onCerrar, onAnulado }) {
  const [motivo, setMotivo] = useState("");
  const alcanza = stock >= movimiento.cantidad;
  const listo = alcanza && motivo.trim().length >= 3;

  const [{ ocupado, error }, enviar] = useEnvio(() => anularIngreso(movimiento.id, motivo), onAnulado);

  return (
    <Modal titulo="Anular ingreso" onCerrar={onCerrar} ocupado={ocupado}>
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-sm text-slate-600">
          Ingreso de <b>{formatoCantidad(movimiento.cantidad)} {insumo.unidad}</b> de {insumo.nombre} del {cuando(movimiento.creado_en)}
          {movimiento.costo_total !== null && <> (pagado {formatoPesos(movimiento.costo_total)})</>}.
        </p>
        {alcanza ? (
          <p className="text-sm text-slate-500">
            Se restan del inventario (quedarían {formatoCantidad(stock - movimiento.cantidad)} {insumo.unidad}) y se quita el gasto que se anotó con esa compra.
            El ingreso queda en el historial como anulado, con tu motivo.
          </p>
        ) : (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Ya solo quedan {formatoCantidad(stock)} {insumo.unidad}: parte de esa mercancía ya se usó, así que este ingreso no se puede anular.
            Si algo se dañó, anótalo como merma.
          </div>
        )}
        <Etiqueta texto="¿Por qué se anula?">
          <input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={255}
            placeholder="Se digitó mal, no llegó el pedido..."
            className={campo}
            autoFocus
            aria-label="Motivo de la anulación"
          />
        </Etiqueta>
        <MensajeError texto={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCerrar} disabled={ocupado} className={botonSecundario}>
            Cancelar
          </button>
          <button
            type="submit"
            disabled={ocupado || !listo}
            className="cursor-pointer rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ocupado ? "Anulando..." : "Anular ingreso"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
