// Cosas que comparten Mesas, Ordenes y PasarelaPago.

const CLAVE_CONTEXTO = "contexto_venta";

// Convierte el carrito de la pantalla en las líneas que entiende el MS de órdenes.
// Cada extra es un producto más: cantidad del ítem × veces que se agregó el extra.
export function armarProductos(carrito) {
  const productos = [];

  carrito.forEach((item) => {
    // Lo que el cliente no quiere ("Sin cebolla") viaja con el producto: lo guarda el servidor
    // para que la cajera lo vea y la comanda lo traiga desde cualquier equipo.
    const linea = { producto_id: item.id, cantidad: item.cantidad };
    if (item.sin && item.sin.length > 0) linea.sin = [...item.sin];
    productos.push(linea);

    const extrasAgrupados = {};
    item.extras.forEach((ext) => {
      extrasAgrupados[ext.id] = (extrasAgrupados[ext.id] || 0) + 1;
    });

    Object.entries(extrasAgrupados).forEach(([extId, qty]) => {
      productos.push({ producto_id: extId, cantidad: item.cantidad * qty });
    });
  });

  return productos;
}

// --- Contexto de la venta: para qué mesa (u orden abierta) es el carrito actual ---
// { mesa: número o null (venta sin número), ordenId: id o null, codigo: texto o null }
// ordenId solo tiene valor cuando se le están agregando productos a una cuenta abierta.

const SIN_CONTEXTO = { mesa: null, ordenId: null, codigo: null };

export function leerContexto(storage = sessionStorage) {
  try {
    const guardado = JSON.parse(storage.getItem(CLAVE_CONTEXTO) || "null");
    return {
      mesa: guardado?.mesa ?? null,
      ordenId: guardado?.ordenId ?? null,
      codigo: guardado?.codigo ?? null,
    };
  } catch {
    return { ...SIN_CONTEXTO };
  }
}

export function guardarContexto(contexto, storage = sessionStorage) {
  storage.setItem(CLAVE_CONTEXTO, JSON.stringify(contexto));
}

// Deja la pantalla de pedidos lista para empezar de cero
export function limpiarVentaEnCurso(storage = sessionStorage) {
  storage.removeItem("orden_en_curso");
  storage.removeItem("subtotal_en_curso");
  storage.removeItem(CLAVE_CONTEXTO);
}

// Al entrar a la pantalla de pedidos desde el tablero llega { mesa, ordenId, codigo }.
// Si es otra mesa distinta de la que tenía el carrito guardado, el carrito se descarta
// (era de otra mesa). Si no llega nada (recarga de la página) se conserva lo guardado.
export function iniciarContexto(estadoNavegacion, storage = sessionStorage) {
  const guardado = leerContexto(storage);

  if (!estadoNavegacion || !("mesa" in estadoNavegacion)) {
    return guardado;
  }

  const nuevo = {
    mesa: estadoNavegacion.mesa ?? null,
    ordenId: estadoNavegacion.ordenId ?? null,
    codigo: estadoNavegacion.codigo ?? null,
  };

  if (nuevo.mesa !== guardado.mesa || nuevo.ordenId !== guardado.ordenId) {
    storage.removeItem("orden_en_curso");
    storage.removeItem("subtotal_en_curso");
  }

  guardarContexto(nuevo, storage);
  return nuevo;
}
