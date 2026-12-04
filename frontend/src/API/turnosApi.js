import { crearCliente, errorDeApi } from "./http";

const api = crearCliente(import.meta.env.VITE_API_TURNOS || "http://localhost:3005");

// Avisa a la barra superior (y a quien escuche) que el turno cambió
const avisarCambio = () => window.dispatchEvent(new Event("turno-cambiado"));

// Mi turno abierto, o null si no tengo
export const obtenerTurnoActual = async () => {
  try {
    const { data } = await api.get("/turnos/actual");
    return data.turno;
  } catch (error) {
    throw errorDeApi(error, "No se pudo consultar el turno");
  }
};

// Ventas por método y efectivo esperado de mi turno abierto
export const obtenerCuadre = async () => {
  try {
    const { data } = await api.get("/turnos/actual/cuadre");
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo calcular el cuadre del turno");
  }
};

// cuerpo: { base_efectivo?, conteo? }
export const abrirTurno = async (cuerpo) => {
  try {
    const { data } = await api.post("/turnos/abrir", cuerpo);
    avisarCambio();
    return data.turno;
  } catch (error) {
    throw errorDeApi(error, "No se pudo abrir el turno");
  }
};

// cuerpo: { conteo, incluye_base, notas }
export const cerrarTurno = async (cuerpo) => {
  try {
    const { data } = await api.post("/turnos/cerrar", cuerpo);
    avisarCambio();
    return data.turno;
  } catch (error) {
    throw errorDeApi(error, "No se pudo cerrar el turno");
  }
};

export const obtenerMisTurnos = async () => {
  try {
    const { data } = await api.get("/turnos/mios");
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar tus turnos");
  }
};

// Solo ADMIN: historial. params: { desde, hasta, estado }
export const listarTurnos = async (params) => {
  try {
    const { data } = await api.get("/turnos", { params });
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo consultar el historial de turnos");
  }
};

// Solo ADMIN: cierra el turno de otro cajero
export const cerrarTurnoComoAdmin = async (id, cuerpo) => {
  try {
    const { data } = await api.post(`/turnos/${id}/cerrar`, cuerpo);
    avisarCambio();
    return data.turno;
  } catch (error) {
    throw errorDeApi(error, "No se pudo cerrar el turno");
  }
};
