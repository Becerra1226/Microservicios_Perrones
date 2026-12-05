import axios from "axios";

const CLAVE_SESION = "usuario_perrones";

export const obtenerToken = () => {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_SESION))?.token || null;
  } catch {
    return null;
  }
};

// Cliente axios que envía el token en cada petición y,
// si el servidor responde 401 estando con sesión, cierra la sesión.
export const crearCliente = (baseURL) => {
  const cliente = axios.create({ baseURL });

  cliente.interceptors.request.use((config) => {
    const token = obtenerToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  cliente.interceptors.response.use(
    (respuesta) => respuesta,
    (error) => {
      // Solo con sesión iniciada: un 401 en el login (clave mala) no debe cerrar nada
      if (error.response?.status === 401 && obtenerToken()) {
        localStorage.removeItem(CLAVE_SESION);
        window.dispatchEvent(new Event("sesion-expirada"));
      }
      return Promise.reject(error);
    },
  );

  return cliente;
};

// Guarda los datos del usuario con sesión (al iniciar sesión o al renovar el token)
export const guardarUsuarioSesion = (usuario) => {
  localStorage.setItem(CLAVE_SESION, JSON.stringify(usuario));
};

// Los datos del usuario con sesión (nombre, rol...), o null si no hay sesión
export const obtenerUsuarioSesion = () => {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_SESION));
  } catch {
    return null;
  }
};

// Convierte un error de axios en un Error con el mensaje del servidor
// (o el mensaje por defecto) y el código HTTP en .status. Si el servidor manda un
// código propio (.codigo) o una lista de pedidos (.pedidos, al cerrar el turno), también se conservan.
export const errorDeApi = (error, mensajePorDefecto) =>
  Object.assign(new Error(error.response?.data?.error || mensajePorDefecto), {
    status: error.response?.status,
    codigo: error.response?.data?.codigo,
    pedidos: error.response?.data?.pedidos,
  });
