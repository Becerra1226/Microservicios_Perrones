const axios = require("axios");

// Habla con el servicio de turnos para que una compra de inventario cuente como gasto. Reenvía el
// token de quien dio el ingreso (así turnos sabe cuál es su turno) y la clave interna (así turnos
// sabe que la petición viene de inventario y no directo de un navegador).

class ErrorDeTurnos extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

function errorDe(error, porDefecto) {
  const status = error.response?.status;
  if (status === 401) return new ErrorDeTurnos(401, "La sesión expiró, inicia sesión de nuevo");
  if (!error.response || !process.env.TURNOS_URL) {
    return new ErrorDeTurnos(503, "El servicio de turnos no está disponible");
  }
  const mensaje = error.response.data?.error;
  if (mensaje && [400, 409].includes(status)) return new ErrorDeTurnos(status, mensaje);
  console.error(error.response.data || error.message);
  return new ErrorDeTurnos(502, porDefecto);
}

const opciones = (authorization) => ({
  headers: { Authorization: authorization, "X-Clave-Interna": process.env.INTERNAL_KEY },
  timeout: 5000,
});

// El turno abierto de quien hace la petición ({ id, abierto_en, ... }) o null si no tiene.
// Lanza ErrorDeTurnos si no se pudo saber.
async function turnoAbierto(authorization) {
  if (!process.env.TURNOS_URL) throw new ErrorDeTurnos(503, "El servicio de turnos no está disponible");
  try {
    const respuesta = await axios.get(`${process.env.TURNOS_URL}/turnos/actual`, opciones(authorization));
    return respuesta.data?.turno || null;
  } catch (error) {
    throw errorDe(error, "Error al consultar el turno");
  }
}

// ¿Tiene turno abierto quien da el ingreso? (true / false; lanza ErrorDeTurnos si no se pudo saber)
async function tieneTurnoAbierto(authorization) {
  return Boolean(await turnoAbierto(authorization));
}

// Anota la compra como gasto. datos: { motivo, valor, metodo_pago, desde_caja }.
// Devuelve { en_turno, turno_id, gasto_id }.
async function anotarGastoDeCompra(datos, authorization) {
  if (!process.env.TURNOS_URL) throw new ErrorDeTurnos(503, "El servicio de turnos no está disponible");
  try {
    const respuesta = await axios.post(`${process.env.TURNOS_URL}/gastos/de-compra`, datos, opciones(authorization));
    return respuesta.data;
  } catch (error) {
    throw errorDe(error, "Error al anotar el gasto");
  }
}

// Quita el gasto que había dejado una compra que se anuló. Devuelve true si lo quitó y false si ya no
// existía (alguien lo había quitado a mano). Lanza ErrorDeTurnos si no se pudo.
async function quitarGastoDeCompra(gasto_id, authorization) {
  if (!process.env.TURNOS_URL) throw new ErrorDeTurnos(503, "El servicio de turnos no está disponible");
  try {
    await axios.delete(`${process.env.TURNOS_URL}/gastos/de-compra/${gasto_id}`, opciones(authorization));
    return true;
  } catch (error) {
    if (error.response?.status === 404) return false;
    throw errorDe(error, "Error al quitar el gasto");
  }
}

module.exports = { ErrorDeTurnos, turnoAbierto, tieneTurnoAbierto, anotarGastoDeCompra, quitarGastoDeCompra };
