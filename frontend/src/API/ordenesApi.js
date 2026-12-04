// src/api/ordenesApi.js
import { crearCliente } from './http';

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

// Cancela una orden que quedó sin cobrar. Si ya no se puede (por ejemplo, ya está
// pagada) el backend responde 409 y se ignora: no es un error para el cajero.
export const cancelarOrden = async (id) => {
  try {
    await api.patch(`/ordenes/${id}/estado`, { estado: 'CANCELADA' });
  } catch {
    // nada que hacer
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

// Marca una orden pagada como entregada (el backend rechaza con 409 si no se puede)
export const marcarEntregada = async (id) => {
  try {
    await api.patch(`/ordenes/${id}/estado`, { estado: 'ENTREGADA' });
  } catch (error) {
    throw Object.assign(
      new Error(error.response?.data?.error || 'Error al marcar la orden como entregada'),
      { status: error.response?.status },
    );
  }
};
