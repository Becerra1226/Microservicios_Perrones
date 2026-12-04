import { crearCliente } from './http';

const api = crearCliente(import.meta.env.VITE_API_PRODUCTOS);

export const obtenerProductos = async () => {
    try {
        const respuesta = await api.get('/productos');
        return respuesta.data;
    } catch (error) {
        throw error.response?.data?.error || 'Error al cargar los productos';
    }
};