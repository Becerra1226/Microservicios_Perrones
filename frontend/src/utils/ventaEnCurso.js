// Recuerda la venta que se está cobrando para poder reintentarla sin duplicar nada.
//
// Si la factura falla (servicio caído, pago mal digitado...) la orden ya fue creada.
// Mientras el pedido sea el mismo, el reintento reutiliza ESA orden y la MISMA clave
// de idempotencia: si la factura sí se había guardado y solo se perdió la respuesta,
// el backend devuelve la factura ya creada en lugar de hacer otra.

const CLAVE = "venta_en_curso";

export function leerIntento(storage = sessionStorage) {
  try {
    return JSON.parse(storage.getItem(CLAVE) || "null");
  } catch {
    return null;
  }
}

export function borrarIntento(storage = sessionStorage) {
  storage.removeItem(CLAVE);
}

// Devuelve { ordenId, idempotencyKey } para esta venta: reutiliza el intento anterior
// si el pedido no cambió, o crea una orden nueva (y descarta la anterior si sobraba).
export async function prepararVenta({
  payloadOrden,
  crearOrden,
  cancelarOrden,
  storage = sessionStorage,
}) {
  // La mesa también cuenta: el mismo pedido para otra mesa es otra orden
  const firma = JSON.stringify([payloadOrden.mesa ?? null, payloadOrden.productos]);
  let intento = leerIntento(storage);

  if (intento && intento.firma === firma) {
    return { ordenId: intento.ordenId, idempotencyKey: intento.idempotencyKey };
  }

  // El pedido cambió: la orden del intento anterior ya no corresponde. Se intenta
  // cancelar (si ya estuviera pagada, el backend lo rechaza y no pasa nada).
  if (intento) {
    try {
      await cancelarOrden(intento.ordenId);
    } catch {
      // si no se pudo cancelar, la venta nueva sigue adelante igual
    }
    borrarIntento(storage);
  }

  const resultado = await crearOrden(payloadOrden);
  const ordenId = resultado.orden_id || resultado.id;

  if (!ordenId) {
    throw new Error("No se obtuvo el ID de la orden creada");
  }

  intento = { firma, ordenId, idempotencyKey: crypto.randomUUID() };
  storage.setItem(CLAVE, JSON.stringify(intento));

  return { ordenId, idempotencyKey: intento.idempotencyKey };
}

// --- Cobrar una orden que ya existe (cuenta abierta de una mesa) ---
// Aquí la orden no se crea ni se cancela: solo hay que recordar la clave de
// idempotencia para que, si el cobro falla a medias, el reintento no duplique la factura.

export function firmaOrdenExistente(ordenId, subtotal) {
  return `existente:${ordenId}:${subtotal}`;
}

// ¿Este cobro es el reintento de uno que ya se había empezado?
export function esReintento(ordenId, subtotal, storage = sessionStorage) {
  return leerIntento(storage)?.firma === firmaOrdenExistente(ordenId, subtotal);
}

export function intentoParaOrdenExistente({ ordenId, subtotal, storage = sessionStorage }) {
  const firma = firmaOrdenExistente(ordenId, subtotal);
  const intento = leerIntento(storage);

  if (intento && intento.firma === firma) {
    return { ordenId, idempotencyKey: intento.idempotencyKey };
  }

  const nuevo = { firma, ordenId, idempotencyKey: crypto.randomUUID() };
  storage.setItem(CLAVE, JSON.stringify(nuevo));

  return { ordenId, idempotencyKey: nuevo.idempotencyKey };
}
