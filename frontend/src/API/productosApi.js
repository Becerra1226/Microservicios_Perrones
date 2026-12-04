import { crearCliente, errorDeApi } from './http';

const api = crearCliente(import.meta.env.VITE_API_PRODUCTOS);

export const obtenerProductos = async () => {
    try {
        const respuesta = await api.get('/productos');
        return respuesta.data;
    } catch (error) {
        throw error.response?.data?.error || 'Error al cargar los productos';
    }
};

// --- Administración de productos (solo ADMIN) ---

export const crearProducto = async (datos) => {
    try {
        const respuesta = await api.post('/productos', datos);
        return respuesta.data;
    } catch (error) {
        throw errorDeApi(error, 'Error al crear el producto');
    }
};

// datos: solo los campos que cambian (nombre, precio, categoria, descripcion, imagen, disponible)
export const actualizarProducto = async (id, datos) => {
    try {
        const respuesta = await api.patch(`/productos/${id}`, datos);
        return respuesta.data;
    } catch (error) {
        throw errorDeApi(error, 'Error al actualizar el producto');
    }
};

export const eliminarProducto = async (id) => {
    try {
        const respuesta = await api.delete(`/productos/${id}`);
        return respuesta.data;
    } catch (error) {
        throw errorDeApi(error, 'Error al eliminar el producto');
    }
};
