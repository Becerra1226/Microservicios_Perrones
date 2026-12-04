import { useState } from "react";
import { X } from "lucide-react";
import { agregarComprobante, borrarComprobante } from "../API/turnosApi";
import DiferenciaCaja from "./DiferenciaCaja";
import ListaFacturasMetodo from "./ListaFacturasMetodo";
import { TEXTOS_COMPROBANTES } from "../utils/comprobantes";
import { TEXTOS_CANTIDAD_COMPROBANTES } from "../utils/metodosPago";
import { formatoPesos, mensajeDe } from "../utils/formato";

const soloHora = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

const Fila = ({ titulo, valor, diferencia, textos }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
    <span className="text-slate-500">{titulo}</span>
    <span className="flex items-center gap-3">
      <span className="font-bold tabular-nums text-slate-900">{valor}</span>
      <DiferenciaCaja diferencia={diferencia} textos={textos} />
    </span>
  </div>
);

// Cuadre de las transferencias dentro del cierre: el cajero anota el valor de cada comprobante
// (la foto queda en su celular) y se compara contra las transferencias cobradas, por cantidad
// y por valor. Si no coinciden, desde aquí mismo puede ver cuáles ventas fueron por transferencia.
//   comprobantes: { cantidad, total, lista }     onCambio(nuevosComprobantes)
//   cobradas: { pagos, total }                    facturas: la lista del resumen de ventas
//   puedeAnotar: false para solo ver (el ADMIN cerrando el turno de otro cajero)
function ComprobantesTransferencia({ comprobantes, cobradas, facturas, onCambio, puedeAnotar = true, deshabilitado = false }) {
  const [valor, setValor] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const bloqueado = ocupado || deshabilitado;

  const agregar = async () => {
    if (!valor || Number(valor) <= 0 || bloqueado) return;
    setOcupado(true);
    setError("");
    try {
      onCambio(await agregarComprobante(Number(valor)));
      setValor("");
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
      onCambio(await borrarComprobante(id));
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-3">
      {puedeAnotar ? (
        <>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={valor}
              onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  agregar();
                }
              }}
              placeholder="Valor del comprobante"
              disabled={bloqueado}
              aria-label="Valor del comprobante de transferencia"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-lg font-bold"
            />
            <button
              type="button"
              onClick={agregar}
              disabled={bloqueado || !valor}
              className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Agregar
            </button>
          </div>
          {valor && <p className="-mt-1 text-sm text-slate-400">= {formatoPesos(Number(valor))}</p>}
        </>
      ) : (
        <p className="text-xs text-slate-400">
          Solo el cajero dueño del turno puede anotar comprobantes.
        </p>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {comprobantes.lista.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {comprobantes.lista.map((c) => (
            <span
              key={c.id}
              className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 text-sm"
            >
              <span className="font-semibold text-slate-800">{formatoPesos(c.valor)}</span>
              <span className="text-xs text-slate-400">{soloHora(c.creado_en)}</span>
              {puedeAnotar ? (
                <button
                  type="button"
                  onClick={() => quitar(c.id)}
                  disabled={bloqueado}
                  aria-label={`Quitar comprobante de ${c.valor}`}
                  className="cursor-pointer rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span className="pr-2" />
              )}
            </span>
          ))}
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-slate-200 p-4">
        <Fila
          titulo="Cantidad: comprobantes / transferencias cobradas"
          valor={`${comprobantes.cantidad} / ${cobradas.pagos}`}
          diferencia={comprobantes.cantidad - cobradas.pagos}
          textos={TEXTOS_CANTIDAD_COMPROBANTES}
        />
        <Fila
          titulo="Valor: comprobantes / cobrado"
          valor={`${formatoPesos(comprobantes.total)} / ${formatoPesos(cobradas.total)}`}
          diferencia={comprobantes.total - cobradas.total}
          textos={TEXTOS_COMPROBANTES}
        />
      </div>

      <ListaFacturasMetodo facturas={facturas} metodo="TRANSFERENCIA" cantidad={cobradas.pagos} />
    </div>
  );
}

export default ComprobantesTransferencia;
