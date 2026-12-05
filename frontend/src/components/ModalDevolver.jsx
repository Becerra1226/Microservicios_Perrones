import { useState } from "react";
import { Loader2 } from "lucide-react";
import Modal from "./admin/Modal";
import { confirmarDevolucion } from "../API/facturacionApi";
import { METODOS_PAGO } from "../utils/metodosPago";
import { formatoPesos, mensajeDe } from "../utils/formato";

// Ventana para confirmar que el cajero ya le dio el dinero al cliente.
// Si fue en efectivo, sale de la caja de este turno y baja el efectivo esperado.
// Puede entregarla cualquier cajero con turno abierto, aunque no sea quien pidió la solicitud.
function ModalDevolver({ solicitud, onHecho, onCerrar }) {
  const [metodo, setMetodo] = useState("EFECTIVO");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const confirmar = async () => {
    setOcupado(true);
    setError("");
    try {
      await confirmarDevolucion(solicitud.id, metodo);
      onHecho(`Devolución de ${formatoPesos(solicitud.valor_devolver)} registrada en tu turno.`);
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <Modal titulo="Confirmar devolución" ocupado={ocupado} onCerrar={onCerrar} ancho="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Devolviste <b className="text-slate-900">{formatoPesos(solicitud.valor_devolver)}</b> al cliente de la venta{" "}
          {solicitud.factura_codigo}. ¿Cómo se lo devolviste?
        </p>
        <div className="grid grid-cols-3 gap-2">
          {METODOS_PAGO.map((m) => (
            <button
              key={m.clave}
              type="button"
              onClick={() => setMetodo(m.clave)}
              disabled={ocupado}
              aria-pressed={metodo === m.clave}
              className={`cursor-pointer rounded-lg border px-2 py-2.5 text-sm font-semibold ${
                metodo === m.clave ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {m.nombre}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-400">
          {metodo === "EFECTIVO"
            ? "El efectivo que debe haber en tu caja baja por este valor."
            : metodo === "TARJETA"
              ? "Lo que debe marcar el datáfono baja por este valor."
              : "Queda anotado en tu turno; la caja no cambia."}
        </p>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            disabled={ocupado}
            className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Volver
          </button>
          <button
            type="button"
            onClick={confirmar}
            disabled={ocupado}
            className="flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
            Ya devolví el dinero
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default ModalDevolver;
