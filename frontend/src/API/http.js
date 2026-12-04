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
