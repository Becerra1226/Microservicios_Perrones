// Notas del pedido ("sin cebolla", "sin salsa"...) de las órdenes de una mesa.
//
// Solo viven en este navegador (localStorage): el servidor no las guarda. Sirven para
// que el cajero vea las especificaciones del pedido de una mesa en su panel.
// Se guardan por orden y por tanda: { "1": [ { nombre, cantidad, sin: [...] } ] }

const PREFIJO = "notas_orden_";

export function guardarNotas(ordenId, ronda, carrito, storage = localStorage) {
  const notas = carrito
    .filter((item) => item.sin && item.sin.length > 0)
    .map((item) => ({
      nombre: item.nombre,
      cantidad: item.cantidad,
      sin: item.sin,
    }));

  if (notas.length === 0) return;

  try {
    const actuales = JSON.parse(storage.getItem(PREFIJO + ordenId) || "{}");
    actuales[ronda] = notas;
    storage.setItem(PREFIJO + ordenId, JSON.stringify(actuales));
  } catch {
    // sin notas el pedido sigue funcionando igual
  }
}

export function leerNotas(ordenId, storage = localStorage) {
  try {
    return JSON.parse(storage.getItem(PREFIJO + ordenId) || "{}");
  } catch {
    return {};
  }
}

// Borra las notas de las órdenes que ya no están abiertas en ninguna mesa
export function limpiarNotasViejas(idsAbiertos, storage = localStorage) {
  try {
    Object.keys(storage)
      .filter((clave) => clave.startsWith(PREFIJO))
      .forEach((clave) => {
        const id = Number(clave.slice(PREFIJO.length));
        if (!idsAbiertos.has(id)) storage.removeItem(clave);
      });
  } catch {
    // no es importante
  }
}
