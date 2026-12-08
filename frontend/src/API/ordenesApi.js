// src/api/ordenesApi.js
import { crearCliente, errorDeApi } from './http';

// Usamos la variable de entorno de Vite, con un respaldo al puerto 3002 sin el '/api'
const api = crearCliente(import.meta.env.VITE_API_ORDENES || 'http://localhost:3002');

export const crearOrden = async (datosOrden) => {
  try {
    // Esto enviará los datos directamente a http://localhost:3002/ordenes
    const respuesta = await api.post('/ordenes', datosOrden);
    return respuesta.data; 
  } catch (error) {
    // Captura el error del backend (ej: "Debe enviar productos") de forma consistente
    throw error.response?.data?.error || 'Error al crear la orden en el servidor';
  }
};

// Cancela una orden que quedó sin cobrar, de forma automática (el pedido cambió antes
// de cobrar). Siempre queda un motivo guardado. Si ya no se puede (por ejemplo, ya está
// pagada) el backend responde 409 y se ignora: no es un error para el cajero.
export const cancelarOrden = async (id) => {
  try {
    await api.patch(`/ordenes/${id}/estado`, {
      estado: 'CANCELADA',
      motivo: 'El pedido cambió antes de cobrar (cancelación automática)',
    });
  } catch {
    // nada que hacer
  }
};

// Errores del servidor como Error con el mensaje y el código HTTP
const errorDe = (error, mensaje) =>
  Object.assign(new Error(error.response?.data?.error || mensaje), {
    status: error.response?.status,
  });

// Cancela un pedido completo que todavía no se cobró. El motivo es obligatorio
// (5 a 255 letras) y el administrador lo puede ver después.
export const cancelarPedido = async (id, motivo) => {
  try {
    await api.patch(`/ordenes/${id}/estado`, { estado: 'CANCELADA', motivo });
  } catch (error) {
    throw errorDe(error, 'No se pudo cancelar el pedido');
  }
};

// Cancela un producto (o parte de sus unidades) de un pedido sin cobrar, aunque ya esté
// entregado. Con motivo obligatorio. Devuelve { total, cancelado, orden_cancelada, ... }
export const cancelarProducto = async (ordenId, { detalle_id, cantidad, motivo }) => {
  try {
    const respuesta = await api.post(`/ordenes/${ordenId}/cancelar-producto`, {
      detalle_id,
      cantidad,
      motivo,
    });
    return respuesta.data;
  } catch (error) {
    throw errorDe(error, 'No se pudo cancelar el producto');
  }
};

// Cancelaciones con su motivo (solo ADMIN). filtros: { desde, hasta, orden_id, tipo }
export const obtenerCancelaciones = async (filtros = {}) => {
  try {
    const respuesta = await api.get('/cancelaciones', { params: filtros });
    return respuesta.data;
  } catch (error) {
    throw errorDe(error, 'No se pudieron consultar las cancelaciones');
  }
};

// Productos vendidos entre dos fechas AAAA-MM-DD (solo ADMIN):
// { desde, hasta, ordenes, unidades, total, productos: [{ producto_id, nombre, cantidad, total }] }
export const obtenerProductosVendidos = async (desde, hasta) => {
  try {
    const respuesta = await api.get('/reportes/productos', { params: { desde, hasta } });
    return respuesta.data;
  } catch (error) {
    throw errorDe(error, 'No se pudieron consultar los productos vendidos');
  }
};

// Lista de órdenes; acepta filtros: { estado, estado_pago }
export const obtenerOrdenes = async (filtros = {}) => {
  try {
    const respuesta = await api.get('/ordenes', { params: filtros });
    return respuesta.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al obtener las órdenes';
  }
};

// Una orden con su detalle (líneas de producto)
export const obtenerOrden = async (id) => {
  try {
    const respuesta = await api.get(`/ordenes/${id}`);
    return respuesta.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al obtener la orden';
  }
};

// Cambia el estado de una orden. Si el backend la rechaza (por ejemplo 409: otro cajero
// ya la cambió, falta pagar...) lanza un Error con el mensaje y el código HTTP.
export const cambiarEstado = async (id, estado) => {
  try {
    await api.patch(`/ordenes/${id}/estado`, { estado });
  } catch (error) {
    throw Object.assign(
      new Error(error.response?.data?.error || 'Error al cambiar el estado de la orden'),
      { status: error.response?.status },
    );
  }
};

// Marca una orden como entregada (el backend rechaza con 409 si no se puede)
export const marcarEntregada = (id) => cambiarEstado(id, 'ENTREGADA');

// El tablero: las mesas activas con la orden abierta de cada una (si tiene)
export const obtenerMesas = async () => {
  try {
    const respuesta = await api.get('/mesas');
    return respuesta.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al obtener las mesas';
  }
};

// ¿Hay algún turno de caja abierto? El mesero solo puede tomar pedidos si lo hay.
// Si no se puede saber, devuelve null (la pantalla no bloquea; el servidor decide al enviar).
export const obtenerTurnoAbierto = async () => {
  try {
    const respuesta = await api.get('/turno-abierto');
    return respuesta.data.abierto === true;
  } catch {
    return null;
  }
};

// Una mesa con su orden abierta y el detalle de la orden (con la tanda de cada línea)
export const obtenerMesa = async (numero) => {
  try {
    const respuesta = await api.get(`/mesas/${numero}`);
    return respuesta.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al obtener la mesa';
  }
};

// Agrega una tanda de productos a una orden abierta (sin pagar ni cancelar)
export const agregarProductos = async (id, productos) => {
  try {
    const respuesta = await api.post(`/ordenes/${id}/productos`, { productos });
    return respuesta.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al agregar los productos';
  }
};

// --- Administración de mesas (solo ADMIN) ---

// Todas las mesas, también las desactivadas
export const obtenerTodasLasMesas = async () => {
  try {
    const respuesta = await api.get('/mesas', { params: { todas: 1 } });
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al obtener las mesas');
  }
};

// Deja activas las mesas 1..cantidad (409 si alguna que se quita tiene un pedido abierto)
export const fijarCantidadMesas = async (cantidad) => {
  try {
    const respuesta = await api.put('/mesas/cantidad', { cantidad });
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al cambiar la cantidad de mesas');
  }
};
