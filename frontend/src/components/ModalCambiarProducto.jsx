import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import Modal from "./admin/Modal";
import CambioProducto from "./CambioProducto";
import { obtenerFacturaDeOrden } from "../API/facturacionApi";
import { mensajeDe } from "../utils/formato";

// Cambiar un producto de un pedido ya pagado desde la pantalla de pedidos (Entregas o Mesas).
// Busca la factura del pedido y abre el formulario del cambio con la línea ya elegida.
//   orden: { id, codigo }      linea: la línea del detalle que se quiere cambiar { id }
//   onHecho(mensaje): el cambio quedó registrado (para refrescar la pantalla)      onCerrar: cerrar la ventana
function ModalCambiarProducto({ orden, linea, onHecho, onCerrar }) {
  const [factura, setFactura] = useState(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let activo = true;
    obtenerFacturaDeOrden(orden.id)
      .then((f) => activo && setFactura(f))
      .catch((err) => activo && setError(mensajeDe(err)));
    return () => {
      activo = false;
    };
  }, [orden.id]);

  return (
    <Modal titulo={`Cambiar un producto · ${orden.codigo}`} ocupado={ocupado} onCerrar={onCerrar} ancho="max-w-xl">
      {!factura && !error && <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {factura && (
        <CambioProducto
          factura={factura}
          lineaInicial={linea?.id}
          onHecho={onHecho}
          onCerrar={onCerrar}
          onOcupado={setOcupado}
        />
      )}
    </Modal>
  );
}

export default ModalCambiarProducto;
