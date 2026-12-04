import { useState } from "react";
import { Loader2 } from "lucide-react";
import PanelDenominaciones from "./PanelDenominaciones";
import DiferenciaCaja from "./DiferenciaCaja";
import { conteoParaEnviar, totalConteo } from "../utils/denominaciones";
import { TEXTOS_COMPROBANTES } from "../utils/comprobantes";
import { formatoPesos } from "../utils/formato";

const Paso = ({ numero, titulo, children }) => (
  <section className="space-y-3">
    <h4 className="flex items-center gap-2 font-bold text-slate-900">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs text-white">
        {numero}
      </span>
      {titulo}
    </h4>
    {children}
  </section>
);

// Cierre de un turno en cuatro pasos: contar el efectivo, decidir cuánto queda en la caja,
// revisar las transferencias y escribir notas.
//   turno: el turno que se cierra       ventasEfectivo / transferenciasCobradas: lo cobrado en él
//   comprobantes: { cantidad, total } anotados      onConfirmar({ conteo, incluye_base, deja_en_caja, notas })
function FormularioCierre({
  turno,
  ventasEfectivo,
  transferenciasCobradas,
  comprobantes,
  ocupado,
  error,
  onConfirmar,
  onCancelar,
}) {
  const [conteo, setConteo] = useState({});
  const [incluyeBase, setIncluyeBase] = useState(true);
  const [dejaTexto, setDejaTexto] = useState(null); // null = todavía se usa la sugerencia
  const [notas, setNotas] = useState("");

  const base = Number(turno.base_efectivo);
  const esperado = Number(ventasEfectivo) + (incluyeBase ? base : 0);
  const contado = totalConteo(conteo);
  const diferencia = contado - esperado;

  // Sugerencia: dejar la misma base con la que se abrió (sin pasarse de lo contado)
  const deja = dejaTexto === null ? Math.min(contado, base) : Number(dejaTexto || 0);
  const dejaDeMas = deja > contado;
  const retira = contado - deja;

  const diferenciaTransferencias = Number(comprobantes?.total || 0) - Number(transferenciasCobradas);

  const enviar = (e) => {
    e.preventDefault();
    if (dejaDeMas) return;
    onConfirmar({
      conteo: conteoParaEnviar(conteo),
      incluye_base: incluyeBase,
      deja_en_caja: deja,
      notas: notas.trim() || undefined,
    });
  };

  return (
    <form onSubmit={enviar} className="space-y-6">
      <Paso numero={1} titulo="Cuenta el efectivo de la caja">
        <PanelDenominaciones conteo={conteo} onChange={setConteo} deshabilitado={ocupado} />

        <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={incluyeBase}
            onChange={(e) => setIncluyeBase(e.target.checked)}
            disabled={ocupado}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            Mi conteo incluye la base de {formatoPesos(base)}
            <span className="block text-xs text-slate-400">
              Desmárcalo solo si ya sacaste la base y cuentas únicamente lo vendido.
            </span>
          </span>
        </label>

        <div className="space-y-2 rounded-xl border border-slate-200 p-4">
          <p className="flex justify-between text-sm">
            <span className="text-slate-500">
              Esperado ({incluyeBase ? "base + " : ""}efectivo vendido {formatoPesos(ventasEfectivo)})
            </span>
            <span className="font-bold tabular-nums text-slate-900">{formatoPesos(esperado)}</span>
          </p>
          <p className="flex justify-between text-sm">
            <span className="text-slate-500">Contado</span>
            <span className="font-bold tabular-nums text-slate-900">{formatoPesos(contado)}</span>
          </p>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-sm font-semibold text-slate-700">Resultado</span>
            <DiferenciaCaja diferencia={diferencia} grande />
          </div>
        </div>
      </Paso>

      <Paso numero={2} titulo="¿Cuánto dinero dejas en la caja?">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            inputMode="numeric"
            value={String(deja)}
            onChange={(e) => setDejaTexto(e.target.value.replace(/\D/g, ""))}
            onFocus={(e) => e.target.select()}
            disabled={ocupado}
            aria-label="Dinero que se deja en la caja"
            className={`w-40 rounded-lg border px-3 py-2 text-lg font-bold ${
              dejaDeMas ? "border-red-400" : "border-slate-300"
            }`}
          />
          <p className="text-sm text-slate-600">
            {dejaDeMas ? (
              <span className="font-semibold text-red-600">
                No puedes dejar más de lo que contaste ({formatoPesos(contado)})
              </span>
            ) : (
              <>
                Retiras <span className="font-bold text-slate-900">{formatoPesos(retira)}</span>
              </>
            )}
          </p>
        </div>
        <p className="text-xs text-slate-400">
          Este valor queda guardado: al abrir el siguiente turno se compara contra lo que cuenten.
        </p>
      </Paso>

      <Paso numero={3} titulo="Transferencias">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 text-sm">
          <div className="space-y-1">
            <p className="text-slate-500">
              Cobradas por transferencia{" "}
              <span className="font-bold text-slate-900">{formatoPesos(transferenciasCobradas)}</span>
            </p>
            <p className="text-slate-500">
              Comprobantes anotados{" "}
              <span className="font-bold text-slate-900">{formatoPesos(comprobantes?.total || 0)}</span>{" "}
              ({comprobantes?.cantidad || 0})
            </p>
          </div>
          <DiferenciaCaja diferencia={diferenciaTransferencias} textos={TEXTOS_COMPROBANTES} />
        </div>
      </Paso>

      <Paso numero={4} titulo="Notas (opcional)">
        <textarea
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          maxLength={255}
          rows={2}
          disabled={ocupado}
          placeholder="Por ejemplo: faltan $2.000 por un vuelto mal dado"
          className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </Paso>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancelar}
          disabled={ocupado}
          className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={ocupado || dejaDeMas}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
          Cerrar turno
        </button>
      </div>
    </form>
  );
}

export default FormularioCierre;
