import { useState } from "react";
import { Loader2 } from "lucide-react";
import Modal from "./admin/Modal";
import { mensajeDe } from "../utils/formato";

export const MIN_MOTIVO = 5;
export const MAX_MOTIVO = 255;

// Ventana que pide un motivo escrito antes de cancelar algo (un pedido, un producto...).
// El motivo queda guardado y el administrador lo puede ver después.
//   titulo / descripcion: qué se va a cancelar          textoBoton: lo que dice el botón rojo
//   maximoCantidad: si es mayor que 1, deja elegir cuántas unidades (por defecto, todas)
//   onConfirmar({ motivo, cantidad }): hace la acción; si falla, se muestra el error aquí
//   onCerrar: se llama al cancelar o cuando onConfirmar termina bien
function ModalMotivo({
  titulo,
  descripcion,
  textoBoton = "Confirmar",
  placeholder = "Por ejemplo: salió un pelo en el producto",
  maximoCantidad = 1,
  etiquetaCantidad = "Unidades a cancelar",
  onConfirmar,
  onCerrar,
}) {
  const [motivo, setMotivo] = useState("");
  const [cantidad, setCantidad] = useState(maximoCantidad);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const largo = motivo.trim().length;
  const valido = largo >= MIN_MOTIVO && largo <= MAX_MOTIVO;

  const enviar = async (e) => {
    e.preventDefault();
    // Esta ventana puede abrirse desde dentro de otro formulario (el cierre del turno):
    // el envío no debe llegar hasta él
    e.stopPropagation();
    if (!valido || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      await onConfirmar({ motivo: motivo.trim(), cantidad: Number(cantidad) });
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <Modal titulo={titulo} ocupado={ocupado} onCerrar={onCerrar} ancho="max-w-md">
      <form onSubmit={enviar} className="space-y-4">
        {descripcion && <p className="text-sm text-slate-600">{descripcion}</p>}

        {maximoCantidad > 1 && (
          <label className="block text-sm font-medium text-slate-700">
            {etiquetaCantidad}
            <select
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              disabled={ocupado}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
            >
              {Array.from({ length: maximoCantidad }, (_, i) => maximoCantidad - i).map((n) => (
                <option key={n} value={n}>
                  {n === maximoCantidad ? `Todas (${n})` : n}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="block text-sm font-medium text-slate-700">
          Motivo (obligatorio)
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={MAX_MOTIVO}
            rows={3}
            disabled={ocupado}
            autoFocus
            placeholder={placeholder}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <span className={`mt-1 block text-xs font-normal ${largo > 0 && !valido ? "text-amber-600" : "text-slate-400"}`}>
            Escribe al menos {MIN_MOTIVO} letras. El administrador verá este motivo.
          </span>
        </label>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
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
            type="submit"
            disabled={!valido || ocupado}
            className="flex cursor-pointer items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
            {textoBoton}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default ModalMotivo;
