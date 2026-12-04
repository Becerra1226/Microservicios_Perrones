import { crearCliente, errorDeApi } from './http';

const api = crearCliente(import.meta.env.VITE_API_USUARIOS);

export const iniciarSesion = async (correo, password) => {
  try {
    // Esto enviará los datos a http://localhost:3003/usuarios/login
    const respuesta = await api.post('/usuarios/login', { correo, password });
    return respuesta.data; 
  } catch (error) {
    // Si el backend responde con un error (ej. 400 o 401), lo capturamos aquí
    throw error.response?.data?.error || 'Error al conectar con el servidor';
  }
};

// --- Administración de usuarios (solo ADMIN) ---

export const listarUsuarios = async () => {
  try {
    const respuesta = await api.get('/usuarios');
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al obtener los usuarios');
  }
};

export const crearUsuario = async (datos) => {
  try {
    const respuesta = await api.post('/usuarios', datos);
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al crear el usuario');
  }
};

// datos: solo los campos que cambian; la contraseña solo si se quiere cambiar
export const actualizarUsuario = async (id, datos) => {
  try {
    const respuesta = await api.patch(`/usuarios/${id}`, datos);
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al actualizar el usuario');
  }
};

export const eliminarUsuario = async (id) => {
  try {
    const respuesta = await api.delete(`/usuarios/${id}`);
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al eliminar el usuario');
  }
};
