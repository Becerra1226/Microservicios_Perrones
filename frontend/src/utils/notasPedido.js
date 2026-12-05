// Notas del pedido ("sin cebolla", "sin salsa"...) de las órdenes de una mesa.
//
// Solo viven en este navegador (localStorage): el servidor no las guarda. Sirven para
// que el cajero vea las especificaciones del pedido de una mesa en su panel.
// Se guardan por orden y por tanda: { "1": [ { nombre, cantidad, sin: [...] } ] }

const PREFIJO = "notas_orden_";
const PREFIJO_TOMO = "tomo_orden_";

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

// Quién tomó cada tanda: { "1": "Ana", "2": "admin" }. Sirve para la reimpresión de la comanda.
export function guardarQuienTomo(ordenId, ronda, nombre, storage = localStorage) {
  if (!nombre) return;
  try {
    const actuales = JSON.parse(storage.getItem(PREFIJO_TOMO + ordenId) || "{}");
    actuales[ronda] = nombre;
    storage.setItem(PREFIJO_TOMO + ordenId, JSON.stringify(actuales));
  } catch {
    // sin el nombre la comanda igual se imprime
  }
}

export function leerQuienTomo(ordenId, storage = localStorage) {
  try {
    return JSON.parse(storage.getItem(PREFIJO_TOMO + ordenId) || "{}");
  } catch {
    return {};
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
    Object.keys(storage).forEach((clave) => {
      const prefijo = [PREFIJO, PREFIJO_TOMO].find((p) => clave.startsWith(p));
      if (!prefijo) return;
      const id = Number(clave.slice(prefijo.length));
      if (!idsAbiertos.has(id)) storage.removeItem(clave);
    });
  } catch {
    // no es importante
  }
}
