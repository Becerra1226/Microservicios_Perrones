import { useState, useEffect, useCallback, useRef } from "react";
import { Loader2 } from "lucide-react";
import Modal from "../admin/Modal";
import FormularioCierre from "../FormularioCierre";
import ResumenCierre from "../ResumenCierre";
import { obtenerCuadre, cerrarTurno } from "../../API/turnosApi";
import { mensajeDe } from "../../utils/formato";

// Cada cuánto se vuelve a pedir el cuadre mientras el cajero cuenta (llegan ventas nuevas)
const SEGUNDOS_ACTUALIZAR = 15;

// Ventana para cerrar el turno propio: carga el cuadre y muestra el formulario;
// al terminar muestra el resumen del cierre. El cuadre se actualiza solo: si entra una venta
// mientras el cajero cuenta, cambian los totales esperados pero lo que ya escribió se queda.
function ModalCerrarTurno({ onCerrar }) {
  const [cuadre, setCuadre] = useState(null);
  const [errorCarga, setErrorCarga] = useState("");
  const [cierre, setCierre] = useState({ ocupado: false, error: "" });
  const [cerrado, setCerrado] = useState(null);
  const [aviso, setAviso] = useState("");
  const facturasVistas = useRef(null);
  const ocupado = cierre.ocupado;

  // Pide el cuadre otra vez; si hay ventas nuevas respecto a lo que ya se veía, lo avisa
  const recargar = useCallback(async () => {
    const datos = await obtenerCuadre();
    const antes = facturasVistas.current;
    facturasVistas.current = datos.resumen.facturas;
    if (antes !== null && datos.resumen.facturas > antes) {
      const nuevas = datos.resumen.facturas - antes;
      setAviso(
        `Entr${nuevas === 1 ? "ó 1 venta nueva" : `aron ${nuevas} ventas nuevas`} mientras cerrabas: el cuadre ya está actualizado y lo que llevas escrito se conserva.`,
      );
    }
    setCuadre(datos);
  }, []);

  useEffect(() => {
    let activo = true;
    const carga = setTimeout(() => {
      recargar().catch((err) => activo && setErrorCarga(mensajeDe(err)));
    }, 0);
    return () => {
      activo = false;
      clearTimeout(carga);
    };
  }, [recargar]);

  // Mientras el formulario está abierto, el cuadre se actualiza solo (sin molestar si falla una vez)
  useEffect(() => {
    if (!cuadre || cerrado || ocupado) return undefined;
    const temporizador = setInterval(() => {
      recargar().catch(() => {});
    }, SEGUNDOS_ACTUALIZAR * 1000);
    return () => clearInterval(temporizador);
  }, [Boolean(cuadre), cerrado, ocupado, recargar]); // eslint-disable-line react-hooks/exhaustive-deps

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
        <ResumenCierre turno={cerrado} destacarFondo gastos={cuadre?.gastos?.lista} />
      </Modal>
    );
  }

  return (
    <Modal titulo="Cerrar turno" ancho="max-w-3xl" ocupado={cierre.ocupado} onCerrar={onCerrar}>
      {aviso && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <span>{aviso}</span>
          <button
            type="button"
            onClick={() => setAviso("")}
            className="shrink-0 cursor-pointer font-semibold underline"
          >
            Entendido
          </button>
        </div>
      )}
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
          ventas={cuadre.resumen}
          comprobantes={cuadre.comprobantes}
          onComprobantes={(comprobantes) => setCuadre((anterior) => ({ ...anterior, comprobantes }))}
          gastos={cuadre.gastos}
          onGastos={(gastos) => setCuadre((anterior) => ({ ...anterior, gastos }))}
          movimientos={cuadre.movimientos_efectivo}
          onMovimientos={(movimientos_efectivo) => setCuadre((anterior) => ({ ...anterior, movimientos_efectivo }))}
          porEntregar={cuadre.por_entregar}
          onRefrescar={() => recargar().catch((err) => setCierre((c) => ({ ...c, error: mensajeDe(err) })))}
          borrador={cuadre.borrador}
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
