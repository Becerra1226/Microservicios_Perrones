import { useState, useEffect, useCallback } from "react";
import { Loader2, Boxes, Plus, ChefHat, ClipboardList, History, TriangleAlert, RefreshCw, Pencil } from "lucide-react";
import { obtenerInsumos, obtenerProducciones, actualizarInsumo } from "../../API/inventarioApi";
import { formatoPesos, mensajeDe } from "../../utils/formato";
import { formatoCantidad, ESTADOS_INSUMO } from "../../utils/inventario";
import {
  ModalNuevoInsumo,
  ModalEditarInsumo,
  ModalEntrada,
  ModalMerma,
  ModalProduccion,
  ModalConteo,
  ModalHistorial,
} from "./Ventanas";
import PestanaRecetas from "./PestanaRecetas";

const cuando = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const botonChico =
  "cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50";

function Existencias({ insumos, onVentana }) {
  if (insumos.length === 0) {
    return (
      <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <Boxes className="mx-auto h-12 w-12 text-slate-300" />
        <h3 className="text-lg font-bold text-slate-900">Todavía no hay insumos</h3>
        <p className="text-sm text-slate-500">
          Empieza creando lo que cuentas en la cocina: la carne cruda, las bolsas de carne porcionada, el pan, el queso...
        </p>
        <button
          onClick={() => onVentana({ tipo: "nuevo" })}
          className="w-full cursor-pointer rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700"
        >
          Crear el primer insumo
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <th className="px-4 py-2">Insumo</th>
            <th className="px-4 py-2 text-right">Hay</th>
            <th className="px-4 py-2 text-right">Avisar si queda menos de</th>
            <th className="px-4 py-2 text-right">Costo por unidad</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {insumos.map((i) => {
            const estado = ESTADOS_INSUMO[i.estado];
            return (
              <tr key={i.id}>
                <td className="px-4 py-2.5">
                  <span className="font-semibold text-slate-800">{i.nombre}</span>
                  {i.tipo === "PRODUCIDO" && <span className="ml-2 text-xs text-slate-400">se produce</span>}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <span className="font-bold tabular-nums text-slate-900">
                    {formatoCantidad(i.stock)} <span className="font-normal text-slate-400">{i.unidad}</span>
                  </span>
                  {i.estado !== "OK" && (
                    <span className={`ml-2 inline-block rounded-md border px-2 py-0.5 text-xs font-bold ${estado.clase}`}>
                      {estado.texto}
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">{i.minimo > 0 ? formatoCantidad(i.minimo) : "—"}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                  {i.costo_promedio > 0 ? formatoPesos(Math.round(i.costo_promedio)) : "—"}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex justify-end gap-1.5">
                    {i.tipo === "PRODUCIDO" ? (
                      <button onClick={() => onVentana({ tipo: "producir", resultado: i.id })} className={botonChico} aria-label={`Producir ${i.nombre}`}>
                        Producir
                      </button>
                    ) : (
                      <button onClick={() => onVentana({ tipo: "entrada", insumo: i })} className={botonChico} aria-label={`Dar ingreso a ${i.nombre}`}>
                        Dar ingreso
                      </button>
                    )}
                    <button onClick={() => onVentana({ tipo: "merma", insumo: i })} className={botonChico} aria-label={`Merma de ${i.nombre}`}>
                      Merma
                    </button>
                    <button onClick={() => onVentana({ tipo: "historial", insumo: i })} className={botonChico} aria-label={`Historial de ${i.nombre}`}>
                      <History className="inline h-3.5 w-3.5" /> Historial
                    </button>
                    <button onClick={() => onVentana({ tipo: "editar", insumo: i })} className={botonChico} aria-label={`Editar ${i.nombre}`}>
                      <Pencil className="inline h-3.5 w-3.5" /> Editar
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Los insumos archivados (los que ya tenían historial cuando se eliminaron): se ven aquí y se pueden restaurar
function Archivados({ onRestaurado }) {
  const [estado, setEstado] = useState({ cargando: true, error: "", lista: [] });
  const [restaurando, setRestaurando] = useState(null);

  const cargarArchivados = useCallback(async () => {
    try {
      const todos = await obtenerInsumos(true);
      setEstado({ cargando: false, error: "", lista: todos.filter((i) => !i.activo) });
    } catch (err) {
      setEstado({ cargando: false, error: mensajeDe(err), lista: [] });
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(cargarArchivados, 0);
    return () => clearTimeout(carga);
  }, [cargarArchivados]);

  const restaurar = async (insumo) => {
    setRestaurando(insumo.id);
    try {
      await actualizarInsumo(insumo.id, { activo: true });
      onRestaurado(`Insumo restaurado: ${insumo.nombre}`);
      await cargarArchivados();
    } catch (err) {
      setEstado((a) => ({ ...a, error: mensajeDe(err) }));
    } finally {
      setRestaurando(null);
    }
  };

  const { cargando, error, lista } = estado;
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-bold text-slate-900">Insumos archivados</h3>
      {cargando && <Loader2 className="h-5 w-5 animate-spin text-slate-400" />}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {!cargando && !error && lista.length === 0 && <p className="text-sm text-slate-400">No hay insumos archivados.</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {lista.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block truncate font-semibold text-slate-800">{i.nombre}</span>
              <span className="block text-xs text-slate-400">
                Tenía {formatoCantidad(i.stock)} {i.unidad}
              </span>
            </span>
            <button onClick={() => restaurar(i)} disabled={restaurando === i.id} className={botonChico} aria-label={`Restaurar ${i.nombre}`}>
              {restaurando === i.id ? "Restaurando..." : "Restaurar"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Producciones() {
  const [estado, setEstado] = useState({ cargando: true, error: "", lista: [] });

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      obtenerProducciones()
        .then((lista) => activo && setEstado({ cargando: false, error: "", lista }))
        .catch((err) => activo && setEstado({ cargando: false, error: mensajeDe(err), lista: [] }));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, []);

  const { cargando, error, lista } = estado;
  if (cargando) {
    return (
      <div className="flex justify-center py-16 text-slate-400">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    );
  }
  if (error) return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>;
  if (lista.length === 0) {
    return <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">Todavía no se ha registrado ninguna producción.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <th className="px-4 py-2">Cuándo</th>
            <th className="px-4 py-2">Se gastó</th>
            <th className="px-4 py-2">Se produjo</th>
            <th className="px-4 py-2 text-right">Pérdida</th>
            <th className="px-4 py-2 text-right">Costo por unidad</th>
            <th className="px-4 py-2">Quién</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lista.map((p) => (
            <tr key={p.id}>
              <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{cuando(p.creado_en)}</td>
              <td className="px-4 py-2.5">
                {formatoCantidad(p.cantidad_usada)} {p.origen.unidad} de {p.origen.nombre}
              </td>
              <td className="px-4 py-2.5 font-semibold text-slate-800">
                {formatoCantidad(p.cantidad_obtenida)} {p.resultado.unidad} de {p.resultado.nombre}
                {p.notas && <span className="block text-xs font-normal text-slate-400">{p.notas}</span>}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                {p.perdida === null ? "—" : `${formatoCantidad(p.perdida)} ${p.origen.unidad} (${Math.round((p.perdida / p.cantidad_usada) * 100)}%)`}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                {p.costo_por_unidad > 0 ? formatoPesos(Math.round(p.costo_por_unidad)) : "—"}
              </td>
              <td className="px-4 py-2.5 text-slate-500">{p.usuario_nombre || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Inventario: lo que hay de cada insumo, las compras, la producción (bolsas), las mermas, los conteos y las
// recetas. El pedido que se envía a cocina descuenta los insumos de su receta; si algo se agota, solo se avisa.
function Inventario() {
  const [estado, setEstado] = useState({ cargando: true, error: "", insumos: [] });
  const [pestana, setPestana] = useState("existencias");
  const [ventana, setVentana] = useState(null);
  const [aviso, setAviso] = useState("");
  const [verArchivados, setVerArchivados] = useState(false);
  // Para que la lista de producciones se vuelva a pedir después de producir
  const [versionProducciones, setVersionProducciones] = useState(0);

  const cargar = useCallback(async () => {
    try {
      setEstado({ cargando: false, error: "", insumos: await obtenerInsumos() });
    } catch (err) {
      setEstado((a) => ({ ...a, cargando: false, error: mensajeDe(err) }));
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    const temporizador = setInterval(cargar, 30000);
    return () => {
      clearTimeout(carga);
      clearInterval(temporizador);
    };
  }, [cargar]);

  const { cargando, error, insumos } = estado;
  const alertas = insumos.filter((i) => i.estado !== "OK");
  const cerrar = () => setVentana(null);
  const guardado = (mensaje) => {
    setVentana(null);
    setAviso(mensaje);
    setVersionProducciones((v) => v + 1);
    cargar();
  };

  const pestanaBoton = (clave, texto) => (
    <button
      type="button"
      onClick={() => setPestana(clave)}
      aria-pressed={pestana === clave}
      className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
        pestana === clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
      }`}
    >
      {texto}
    </button>
  );

  if (cargando) {
    return (
      <div className="flex justify-center py-24 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <Boxes className="h-6 w-6" />
            Inventario
          </h2>
          <p className="mt-1 text-sm text-slate-500">Lo que hay en la cocina. Cada pedido descuenta lo que gasta su receta.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={cargar} aria-label="Actualizar" className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button onClick={() => setVentana({ tipo: "conteo" })} disabled={insumos.length === 0} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            <ClipboardList className="h-4 w-4" />
            Contar inventario
          </button>
          <button onClick={() => setVentana({ tipo: "producir" })} disabled={insumos.length < 2} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            <ChefHat className="h-4 w-4" />
            Producir
          </button>
          <button onClick={() => setVentana({ tipo: "nuevo" })} className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-bold text-white hover:bg-slate-700">
            <Plus className="h-4 w-4" />
            Nuevo insumo
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
      {aviso && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          <span>{aviso}</span>
          <button onClick={() => setAviso("")} aria-label="Cerrar aviso" className="cursor-pointer font-bold">✕</button>
        </div>
      )}

      {alertas.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">
              {alertas.filter((i) => i.estado === "AGOTADO").length > 0 &&
                `Agotado: ${alertas.filter((i) => i.estado === "AGOTADO").map((i) => i.nombre).join(", ")}. `}
              {alertas.filter((i) => i.estado === "BAJO").length > 0 &&
                `Queda poco: ${alertas.filter((i) => i.estado === "BAJO").map((i) => i.nombre).join(", ")}.`}
            </p>
            <p className="text-xs opacity-80">Se puede seguir vendiendo; esto es solo un aviso. Si el conteo no coincide, haz un conteo físico.</p>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        {pestanaBoton("existencias", "Existencias")}
        {pestanaBoton("producciones", "Producciones")}
        {pestanaBoton("recetas", "Recetas")}
      </div>

      {pestana === "existencias" && <Existencias insumos={insumos} onVentana={setVentana} />}
      {pestana === "existencias" && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setVerArchivados((v) => !v)}
            aria-expanded={verArchivados}
            className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900"
          >
            {verArchivados ? "Ocultar archivados" : "Ver archivados"}
          </button>
          {verArchivados && (
            <Archivados
              onRestaurado={(mensaje) => {
                setAviso(mensaje);
                cargar();
              }}
            />
          )}
        </div>
      )}
      {pestana === "producciones" && <Producciones key={versionProducciones} />}
      {pestana === "recetas" && <PestanaRecetas insumos={insumos} onAviso={setAviso} />}

      {ventana?.tipo === "nuevo" && <ModalNuevoInsumo onCerrar={cerrar} onGuardado={guardado} />}
      {ventana?.tipo === "editar" && <ModalEditarInsumo insumo={ventana.insumo} onCerrar={cerrar} onGuardado={guardado} />}
      {ventana?.tipo === "entrada" && <ModalEntrada insumo={ventana.insumo} onCerrar={cerrar} onGuardado={guardado} />}
      {ventana?.tipo === "merma" && <ModalMerma insumo={ventana.insumo} onCerrar={cerrar} onGuardado={guardado} />}
      {ventana?.tipo === "producir" && (
        <ModalProduccion insumos={insumos} resultadoInicial={ventana.resultado || null} onCerrar={cerrar} onGuardado={guardado} />
      )}
      {ventana?.tipo === "conteo" && <ModalConteo insumos={insumos} onCerrar={cerrar} onGuardado={guardado} />}
      {ventana?.tipo === "historial" && <ModalHistorial insumo={ventana.insumo} onCerrar={cerrar} onCambio={cargar} />}
    </div>
  );
}

export default Inventario;
