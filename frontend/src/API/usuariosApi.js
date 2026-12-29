import { crearCliente, errorDeApi, obtenerToken, obtenerUsuarioSesion, guardarUsuarioSesion } from './http';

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

// --- Sesión corta que se renueva sola ---

let renovacionEnCurso = null;

// Pide un token nuevo (el servidor vuelve a leer el usuario: rol y nombre actuales).
// Si varias partes la piden a la vez, se hace una sola petición.
// Si el servidor dice 401 (sesión terminada), el cliente HTTP cierra la sesión solo.
// Si falla por red o error del servidor, no pasa nada: se reintenta en la próxima revisión.
export const renovarSesion = () => {
  if (!renovacionEnCurso) {
    const tokenEnviado = obtenerToken();
    renovacionEnCurso = api
      .post('/usuarios/renovar')
      .then((respuesta) => {
        // Si mientras tanto cerró sesión o entró otro usuario, no se guarda nada
        if (!tokenEnviado || obtenerToken() !== tokenEnviado) return null;
        const renovado = { ...obtenerUsuarioSesion(), ...respuesta.data };
        guardarUsuarioSesion(renovado);
        window.dispatchEvent(new CustomEvent('sesion-renovada', { detail: renovado }));
        return renovado;
      })
      .catch(() => null)
      .finally(() => {
        renovacionEnCurso = null;
      });
  }
  return renovacionEnCurso;
};

// Avisa al servidor que se cerró la sesión para que ese token deje de servir.
// Sin esperar respuesta: si falla, igual se cierra aquí (el token vence solo en 15 minutos).
export const cerrarSesionEnServidor = () => {
  const token = obtenerToken();
  if (!token) return;
  fetch(`${import.meta.env.VITE_API_USUARIOS}/usuarios/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    keepalive: true,
  }).catch(() => {});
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

// Quita el bloqueo por intentos fallidos de contraseña
export const desbloquearUsuario = async (id) => {
  try {
    const respuesta = await api.post(`/usuarios/${id}/desbloquear`);
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al desbloquear el usuario');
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

// Registro de auditoría (solo ADMIN). filtros: { desde, hasta (AAAA-MM-DD), usuario_id, accion, servicio, q, pagina, limite }
// Devuelve { total, pagina, limite, paginas, lista: [{ id, fecha, usuario_id, usuario_nombre, rol, servicio, accion, entidad, entidad_id, detalle, ip }] }
export const listarAuditoria = async (filtros = {}) => {
  try {
    const limpios = Object.fromEntries(
      Object.entries(filtros).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    );
    const respuesta = await api.get('/auditoria', { params: limpios });
    return respuesta.data;
  } catch (error) {
    throw errorDeApi(error, 'Error al consultar el registro de auditoría');
  }
};
