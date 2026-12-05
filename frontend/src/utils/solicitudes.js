// Textos y ayudas compartidos por las pantallas de anulaciones, cambios y devoluciones

export const TIPOS_SOLICITUD = {
  ANULACION: "Anulación de la venta",
  CAMBIO_METODO: "Cambio de método de pago",
  DEVOLUCION_PARCIAL: "Devolución de producto",
  CAMBIO_PRODUCTO: "Cambio de producto",
};

export const ESTADOS_SOLICITUD = {
  PENDIENTE: { texto: "Pendiente", clases: "bg-amber-100 text-amber-800" },
  APROBADA: { texto: "Aprobada", clases: "bg-emerald-100 text-emerald-800" },
  RECHAZADA: { texto: "Rechazada", clases: "bg-red-100 text-red-700" },
};

// Cómo se ve una solicitud dentro de una fila de ventas (la factura trae un resumen corto)
export function etiquetaDeSolicitud(s) {
  if (s.estado === "PENDIENTE") return { texto: "Solicitud pendiente", clases: "bg-amber-100 text-amber-800" };
  if (s.estado === "APROBADA" && s.valor_devolver > 0 && !s.devuelto) {
    return { texto: "Devolución por hacer", clases: "bg-sky-100 text-sky-800" };
  }
  return null;
}

export const fechaHoraCorta = (fecha) =>
  fecha
    ? new Date(fecha).toLocaleString("es-CO", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
