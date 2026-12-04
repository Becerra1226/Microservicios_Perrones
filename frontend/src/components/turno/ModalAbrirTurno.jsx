import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import Modal from "../admin/Modal";
import PanelDenominaciones from "../PanelDenominaciones";
import { abrirTurno, obtenerInfoApertura } from "../../API/turnosApi";
import { conteoParaEnviar, totalConteo } from "../../utils/denominaciones";
import { formatoPesos, mensajeDe } from "../../utils/formato";

const fechaCorta = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

// Ventana para abrir el turno: se cuenta la base de la caja y, si no coincide con lo que
// quedó en el último cierre, se puede abrir igual pero dejando una nota.
function ModalAbrirTurno({ onCerrar }) {
  const [apertura, setApertura] = useState({ cargando: true, esperada: null, anterior: null });
  const [escribir, setEscribir] = useState(false);
  const [conteo, setConteo] = useState({});
  const [valor, setValor] = useState("");
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      obtenerInfoApertura()
        .then((info) => activo && setApertura({ cargando: false, ...info }))
        .catch(() => activo && setApertura({ cargando: false, esperada: null, anterior: null }));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, []);

  const base = escribir ? Number(valor || 0) : totalConteo(conteo);
  const hayEsperada = apertura.esperada !== null && apertura.esperada !== undefined;
  const diferencia = hayEsperada ? base - apertura.esperada : 0;
  const necesitaNota = hayEsperada && diferencia !== 0;

  const abrir = async () => {
    setOcupado(true);
    setError("");
    try {
      const cuerpo = escribir
        ? { base_efectivo: base }
        : { conteo: conteoParaEnviar(conteo) };
      if (nota.trim()) cuerpo.nota = nota.trim();
      await abrirTurno(cuerpo);
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <Modal titulo="Abrir turno" ancho="max-w-2xl" ocupado={ocupado} onCerrar={onCerrar}>
      <div className="space-y-4">
        <div>
          <p className="font-semibold text-slate-800">¿Con cuánto efectivo abres la caja?</p>
          {hayEsperada && (
            <p className="mt-1 text-sm text-slate-500">
              Al último cierre ({apertura.anterior?.usuario_nombre},{" "}
              {apertura.anterior ? fechaCorta(apertura.anterior.cerrado_en) : ""}) quedaron{" "}
              <span className="font-bold text-slate-800">{formatoPesos(apertura.esperada)}</span>.
            </p>
          )}
        </div>

        {apertura.cargando ? (
          <div className="flex justify-center py-8 text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin" />
          </div>
        ) : escribir ? (
          <label className="block text-sm font-medium text-slate-700">
            Total de la base ($)
            <input
              type="text"
              inputMode="numeric"
              autoFocus
              value={valor}
              onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
              placeholder="0"
              disabled={ocupado}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
            />
          </label>
        ) : (
          <PanelDenominaciones conteo={conteo} onChange={setConteo} deshabilitado={ocupado} />
        )}

        {!apertura.cargando && (
          <button
            type="button"
            onClick={() => setEscribir((v) => !v)}
            disabled={ocupado}
            className="cursor-pointer text-sm text-slate-500 underline hover:text-slate-800"
          >
            {escribir ? "Prefiero contar billetes y monedas" : "Prefiero escribir el total"}
          </button>
        )}

        {necesitaNota && (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
            <p className="font-semibold text-amber-800">
              {diferencia < 0
                ? `Empiezas con ${formatoPesos(Math.abs(diferencia))} de menos`
                : `Empiezas con ${formatoPesos(diferencia)} de más`}{" "}
              que lo que quedó.
            </p>
            <label className="block text-slate-700">
              Anota por qué (se guarda en el turno)
              <textarea
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                maxLength={255}
                rows={2}
                disabled={ocupado}
                placeholder="Por ejemplo: faltaba un billete de $10.000 del turno anterior"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
            </label>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <button
          onClick={abrir}
          disabled={ocupado || apertura.cargando || (necesitaNota && !nota.trim())}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {ocupado && <Loader2 className="h-5 w-5 animate-spin" />}
          Abrir turno con {formatoPesos(base)}
        </button>
      </div>
    </Modal>
  );
}

export default ModalAbrirTurno;
