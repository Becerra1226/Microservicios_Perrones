import { useState } from "react";
import { X } from "lucide-react";
import { agregarMovimientoEfectivo, borrarMovimientoEfectivo } from "../API/turnosApi";
import { fechaHoraCorta } from "../utils/solicitudes";
import { formatoPesos, mensajeDe } from "../utils/formato";

// Retiros e ingresos de efectivo de un turno: plata que sale de la caja (por ejemplo el jefe saca
// dinero) o que entra a ella (por ejemplo un aporte para dar cambio). Siempre llevan su motivo. Bajan
// o suben lo que debe haber en la caja, pero no son gastos ni ventas: no salen en las estadísticas.
//   movimientos: { cantidad, retiros, ingresos, neto, lista }     onCambio(nuevos): se anotó o quitó uno
//   puedeAnotar: false para solo ver (por ejemplo, el ADMIN cerrando el turno de otro cajero)
//   compacto: el formulario queda escondido tras un botón (así el cierre no se llena)
const TIPOS = {
  RETIRO: {
    nombre: "Retiro",
    ayuda: "Sale plata de la caja",
    placeholder: "¿Para qué se sacó? (por ejemplo: retiro del jefe)",
    signo: "−",
  },
  INGRESO: {
    nombre: "Ingreso",
    ayuda: "Entra plata a la caja",
    placeholder: "¿De dónde entró? (por ejemplo: aporte para dar cambio)",
    signo: "+",
  },
};

function MovimientosEfectivo({ movimientos, onCambio, puedeAnotar = true, deshabilitado = false, compacto = false }) {
  const [desplegado, setDesplegado] = useState(false);
  const [tipo, setTipo] = useState("RETIRO");
  const [motivo, setMotivo] = useState("");
  const [valor, setValor] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const bloqueado = ocupado || deshabilitado;
  const listo = motivo.trim().length >= 3 && Number(valor) > 0;

  const agregar = async () => {
    if (!listo || bloqueado) return;
    setOcupado(true);
    setError("");
    try {
      onCambio(await agregarMovimientoEfectivo({ tipo, motivo: motivo.trim(), valor: Number(valor) }));
      setMotivo("");
      setValor("");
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
      onCambio(await borrarMovimientoEfectivo(id));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  // Un Enter dentro de los campos anota el movimiento (sin cerrar el turno ni enviar el formulario)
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
          + Anotar un retiro o ingreso de efectivo
        </button>
      )}

      {puedeAnotar && (!compacto || desplegado) ? (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tipo de movimiento de efectivo">
            {Object.entries(TIPOS).map(([clave, t]) => (
              <button
                key={clave}
                type="button"
                onClick={() => setTipo(clave)}
                disabled={bloqueado}
                aria-pressed={tipo === clave}
                className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${
                  tipo === clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {t.nombre}
              </button>
            ))}
            <span className="text-xs text-slate-400">{TIPOS[tipo].ayuda}</span>
          </div>
          <input
            type="text"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            onKeyDown={alTeclear}
            maxLength={255}
            placeholder={TIPOS[tipo].placeholder}
            disabled={bloqueado}
            aria-label="Motivo del movimiento de efectivo"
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
              aria-label="Valor del movimiento de efectivo"
              className="w-36 rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
            />
            <button
              type="button"
              onClick={agregar}
              disabled={bloqueado || !listo}
              className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {`Anotar ${TIPOS[tipo].nombre.toLowerCase()}`}
            </button>
          </div>
          {valor && <p className="text-sm text-slate-400">= {formatoPesos(Number(valor))}</p>}
        </div>
      ) : (
        !puedeAnotar && (
          <p className="text-xs text-slate-400">Solo el cajero dueño del turno puede anotar retiros e ingresos.</p>
        )
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}

      {movimientos.lista.length === 0 ? (
        !compacto && <p className="text-sm text-slate-400">Todavía no hay retiros ni ingresos de efectivo en este turno.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
          {movimientos.lista.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-800">{m.motivo}</span>
                <span className="block text-xs text-slate-400">
                  {TIPOS[m.tipo]?.nombre || m.tipo} · {fechaHoraCorta(m.creado_en)} · {m.registrado_por}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="font-bold tabular-nums text-slate-900">
                  {TIPOS[m.tipo]?.signo}
                  {formatoPesos(m.valor)}
                </span>
                {puedeAnotar && (
                  <button
                    type="button"
                    onClick={() => quitar(m.id)}
                    disabled={bloqueado}
                    aria-label={`Quitar ${TIPOS[m.tipo]?.nombre.toLowerCase() || "movimiento"} ${m.motivo}`}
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

      {movimientos.lista.length > 0 && (
        <p className="flex flex-wrap justify-between gap-x-4 text-sm text-slate-600">
          <span>
            Retiros: <span className="font-bold text-slate-900">{formatoPesos(movimientos.retiros.total)}</span> · Ingresos:{" "}
            <span className="font-bold text-slate-900">{formatoPesos(movimientos.ingresos.total)}</span>
          </span>
          <span>
            En la caja:{" "}
            <span className="font-bold text-slate-900">
              {movimientos.neto < 0 ? "−" : movimientos.neto > 0 ? "+" : ""}
              {formatoPesos(Math.abs(movimientos.neto))}
            </span>
          </span>
        </p>
      )}
    </div>
  );
}

export default MovimientosEfectivo;
