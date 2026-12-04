import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import Modal from "../admin/Modal";
import FormularioCierre from "../FormularioCierre";
import ResumenCierre from "../ResumenCierre";
import { obtenerCuadre, cerrarTurno } from "../../API/turnosApi";
import { mensajeDe } from "../../utils/formato";

// Ventana para cerrar el turno propio: carga el cuadre y muestra el formulario;
// al terminar muestra el resumen del cierre.
function ModalCerrarTurno({ onCerrar }) {
  const [cuadre, setCuadre] = useState(null);
  const [errorCarga, setErrorCarga] = useState("");
  const [cierre, setCierre] = useState({ ocupado: false, error: "" });
  const [cerrado, setCerrado] = useState(null);

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      obtenerCuadre()
        .then((datos) => activo && setCuadre(datos))
        .catch((err) => activo && setErrorCarga(mensajeDe(err)));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, []);

  const confirmar = async (cuerpo) => {
    setCierre({ ocupado: true, error: "" });
    try {
      setCerrado(await cerrarTurno(cuerpo));
    } catch (err) {
      setCierre({ ocupado: false, error: mensajeDe(err) });
    }
  };

  if (cerrado) {
    return (
      <Modal titulo="Turno cerrado" onCerrar={onCerrar}>
        <ResumenCierre turno={cerrado} destacarFondo />
      </Modal>
    );
  }

  return (
    <Modal titulo="Cerrar turno" ancho="max-w-3xl" ocupado={cierre.ocupado} onCerrar={onCerrar}>
      {errorCarga && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorCarga}
        </div>
      )}
      {!cuadre && !errorCarga && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}
      {cuadre && (
        <FormularioCierre
          turno={cuadre.turno}
          ventasEfectivo={cuadre.resumen.por_metodo.EFECTIVO.total}
          transferenciasCobradas={cuadre.resumen.por_metodo.TRANSFERENCIA.total}
          comprobantes={cuadre.comprobantes}
          ocupado={cierre.ocupado}
          error={cierre.error}
          onConfirmar={confirmar}
          onCancelar={onCerrar}
        />
      )}
    </Modal>
  );
}

export default ModalCerrarTurno;
