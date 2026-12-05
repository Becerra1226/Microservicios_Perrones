// Una cancelación solo representa una pérdida si el producto ya había salido de la cocina
// (el pedido estaba LISTA o ENTREGADA). Si se canceló mientras estaba en preparación sin salir
// (PENDIENTE), no se perdió nada: se muestra sin valor y no suma en los totales.
export const salioDeCocina = (cancelacion) => cancelacion.estado_orden !== "PENDIENTE";

// Lo que se perdió en una lista de cancelaciones (solo lo que ya había salido)
export const totalPerdido = (cancelaciones) =>
  cancelaciones.filter(salioDeCocina).reduce((suma, c) => suma + Number(c.valor), 0);
