import { createPortal } from "react-dom";
import { X } from "lucide-react";

// Ventana emergente centrada. Se cierra con la X o tocando fuera,
// salvo que esté "ocupada" (por ejemplo, mientras se guarda).
// Se dibuja directamente en <body> (portal): así una ventana abierta desde dentro de un
// formulario no queda como un formulario dentro de otro, que el navegador no permite.
function Modal({ titulo, onCerrar, ocupado = false, ancho = "max-w-lg", children }) {
  const cerrar = () => {
    if (!ocupado) onCerrar();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={cerrar}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`flex max-h-[90vh] w-full ${ancho} flex-col overflow-hidden rounded-2xl bg-white shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-lg font-bold text-slate-900">{titulo}</h3>
          <button
            onClick={cerrar}
            className="cursor-pointer rounded-full p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export default Modal;
