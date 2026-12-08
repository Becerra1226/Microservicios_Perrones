import { useState, useEffect } from "react";
import { X } from "lucide-react";
import { agregarGasto, borrarGasto } from "../API/turnosApi";
import { obtenerCategorias } from "../API/gastosApi";
import { METODOS_PAGO, nombreDeMetodo } from "../utils/metodosPago";
import { fechaHoraCorta } from "../utils/solicitudes";
import { formatoPesos, mensajeDe } from "../utils/formato";

// Los gastos de un turno: imprevistos que salen de la caja (casi siempre en efectivo) o se pagan
// con tarjeta o transferencia. Cada uno lleva su motivo, su valor y el método con que se pagó.
// Solo los de efectivo bajan lo que debe haber en la caja; los otros quedan anotados.
//   gastos: { cantidad, total, por_metodo, lista }      onCambio(nuevosGastos): se anotó o quitó uno
//   puedeAnotar: false para solo ver (por ejemplo, el ADMIN cerrando el turno de otro cajero)
//   compacto: el formulario queda escondido tras un botón "Agregar un gasto" (así el cierre no se llena)
function GastosTurno({ gastos, onCambio, puedeAnotar = true, deshabilitado = false, compacto = false }) {
  const [desplegado, setDesplegado] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [valor, setValor] = useState("");
  const [metodo, setMetodo] = useState("EFECTIVO");
  const [categorias, setCategorias] = useState([]);
  const [categoria, setCategoria] = useState(null); // null = todavía no se ha tocado (se propone "Otros")
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  // Las categorías con que se clasifica el gasto. Si no cargan, el gasto se puede anotar igual (sin categoría).
  useEffect(() => {
    if (!puedeAnotar) return undefined;
    let activo = true;
    const carga = setTimeout(() => {
      obtenerCategorias()
        .then((lista) => activo && setCategorias(lista))
        .catch(() => {});
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [puedeAnotar]);

  // Si el cajero no escogió, se propone "Otros" (así casi nunca queda un gasto sin clasificar)
  const categoriaElegida = categoria ?? String(categorias.find((c) => c.nombre === "Otros")?.id ?? "");

  const bloqueado = ocupado || deshabilitado;
  const listo = motivo.trim().length >= 3 && Number(valor) > 0;

  const agregar = async () => {
    if (!listo || bloqueado) return;
    setOcupado(true);
    setError("");
    try {
      onCambio(
        await agregarGasto({
          motivo: motivo.trim(),
          valor: Number(valor),
          metodo_pago: metodo,
          ...(categoriaElegida ? { categoria_id: Number(categoriaElegida) } : {}),
        }),
      );
      setMotivo("");
      setValor("");
      setMetodo("EFECTIVO");
      setCategoria(null);
      setDesplegado(false);
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async (id) => {
    setOcupado(true);
    setError("");
    try {
      onCambio(await borrarGasto(id));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  // Un Enter dentro de los campos agrega el gasto (sin cerrar el turno ni enviar el formulario)
  const alTeclear = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      agregar();
    }
  };

  return (
    <div className="space-y-3">
      {puedeAnotar && compacto && !desplegado && (
        <button
          type="button"
          onClick={() => setDesplegado(true)}
          disabled={bloqueado}
          className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900 disabled:opacity-50"
        >
          + Agregar un gasto
        </button>
      )}

      {puedeAnotar && (!compacto || desplegado) ? (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <input
            type="text"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            onKeyDown={alTeclear}
            maxLength={255}
            placeholder="¿En qué se gastó? (por ejemplo: hielo, gas, un domiciliario)"
            disabled={bloqueado}
            aria-label="Motivo del gasto"
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={valor}
              onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
              onKeyDown={alTeclear}
              placeholder="Valor"
              disabled={bloqueado}
              aria-label="Valor del gasto"
              className="w-36 rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
            />
            {categorias.length > 0 && (
              <select
                value={categoriaElegida}
                onChange={(e) => setCategoria(e.target.value)}
                disabled={bloqueado}
                aria-label="Categoría del gasto"
                className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-700"
              >
                <option value="">Sin categoría</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            )}
            <select
              value={metodo}
              onChange={(e) => setMetodo(e.target.value)}
              disabled={bloqueado}
              aria-label="Método con que se pagó el gasto"
              className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-700"
            >
              {METODOS_PAGO.map((m) => (
                <option key={m.clave} value={m.clave}>
                  {m.nombre}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={agregar}
              disabled={bloqueado || !listo}
              className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Agregar gasto
            </button>
          </div>
          {valor && <p className="text-sm text-slate-400">= {formatoPesos(Number(valor))}</p>}
        </div>
      ) : (
        !puedeAnotar && <p className="text-xs text-slate-400">Solo el cajero dueño del turno puede anotar gastos.</p>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}

      {gastos.lista.length === 0 ? (
        !compacto && <p className="text-sm text-slate-400">Todavía no hay gastos anotados en este turno.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
          {gastos.lista.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-800">{g.motivo}</span>
                <span className="block text-xs text-slate-400">
                  {g.categoria ? `${g.categoria} · ` : ""}
                  {nombreDeMetodo(g.metodo_pago)} · {fechaHoraCorta(g.creado_en)} · {g.registrado_por}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="font-bold tabular-nums text-slate-900">{formatoPesos(g.valor)}</span>
                {puedeAnotar && (
                  <button
                    type="button"
                    onClick={() => quitar(g.id)}
                    disabled={bloqueado}
                    aria-label={`Quitar gasto ${g.motivo}`}
                    className="cursor-pointer rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {gastos.lista.length > 0 && (
        <p className="flex flex-wrap justify-between gap-x-4 text-sm text-slate-600">
          <span>
            Total gastado: <span className="font-bold text-slate-900">{formatoPesos(gastos.total)}</span>
          </span>
          <span>
            Sale de la caja (efectivo):{" "}
            <span className="font-bold text-slate-900">{formatoPesos(gastos.por_metodo.EFECTIVO.total)}</span>
          </span>
        </p>
      )}
    </div>
  );
}

export default GastosTurno;
