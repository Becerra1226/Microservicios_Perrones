import ModalMotivo from "./ModalMotivo";
import { cancelarProducto } from "../API/ordenesApi";
import { obtenerFacturaDeOrden, crearSolicitud } from "../API/facturacionApi";
import { formatoPesos } from "../utils/formato";

// Cancelar un producto de un pedido, aunque ya se haya entregado (salió un pelo, vino dañado...).
//  - Pedido SIN pagar: se cancela al instante y el motivo queda guardado para el administrador.
//  - Pedido YA pagado: se envía una solicitud de devolución; el administrador la aprueba y luego
//    el cajero confirma que devolvió el dinero (sale de la caja de su turno).
//   orden: { id, codigo, estado_pago }      linea: una línea del detalle { id, cantidad, nombre_producto, subtotal }
//   onHecho(mensaje): se llamó bien (para refrescar la pantalla)       onCerrar: cerrar la ventana
function ModalCancelarProducto({ orden, linea, onHecho, onCerrar }) {
  const pagada = orden.estado_pago === "PAGADA";
  const cantidadLinea = Number(linea.cantidad);

  const confirmar = async ({ motivo, cantidad }) => {
    if (!pagada) {
      const r = await cancelarProducto(orden.id, { detalle_id: Number(linea.id), cantidad, motivo });
      onHecho(
        r.orden_cancelada
          ? "Producto cancelado. Como no quedaba ninguno, el pedido quedó cancelado."
          : `Producto cancelado. Nuevo total del pedido: ${formatoPesos(r.total)}.`,
      );
      return;
    }

    const factura = await obtenerFacturaDeOrden(orden.id);
    await crearSolicitud({
      factura_id: factura.id,
      tipo: "DEVOLUCION_PARCIAL",
      motivo,
      items: [{ detalle_id: Number(linea.id), cantidad }],
    });
    onHecho(
      "Solicitud de devolución enviada. Cuando el administrador la apruebe, devuelve el dinero y confírmalo en Mi turno.",
    );
  };

  return (
    <ModalMotivo
      titulo={pagada ? "Devolver un producto ya pagado" : "Cancelar producto"}
      descripcion={
        pagada ? (
          <>
            <b>{linea.nombre_producto}</b> del pedido {orden.codigo} ya está pagado. Se enviará una
            solicitud al administrador; el dinero se devuelve cuando la apruebe.
          </>
        ) : (
          <>
            Vas a cancelar <b>{linea.nombre_producto}</b> del pedido {orden.codigo}. El total del
            pedido baja y no se cobra.
          </>
        )
      }
      textoBoton={pagada ? "Enviar solicitud" : "Cancelar producto"}
      maximoCantidad={cantidadLinea}
      etiquetaCantidad={pagada ? "Unidades a devolver" : "Unidades a cancelar"}
      onConfirmar={confirmar}
      onCerrar={onCerrar}
    />
  );
}

export default ModalCancelarProducto;
