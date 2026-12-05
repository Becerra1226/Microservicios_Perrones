const axios = require("axios");

// Cosas que comparten los controladores de facturación: errores con código HTTP, valores en
// pesos y las llamadas a los otros servicios (Órdenes y Turnos). Siempre reenvían el token de
// quien hace la petición, así cada servicio sabe quién es. Las llamadas a Órdenes que cambian
// dinero o estados (pago, anular, cambiar producto) además llevan la clave interna.

const METODOS_VALIDOS = ["EFECTIVO", "TARJETA", "TRANSFERENCIA"];
// decimal(10,2) admite hasta 99.999.999,99; en pesos enteros el tope es este
const MAX_PESOS = 99999999;

// Error con un código HTTP asociado, para responder de forma clara
class ErrorDeServicio extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// En Colombia no se manejan centavos: todos los valores son pesos enteros.
// Acepta un número entero o un texto de solo dígitos ("25000"); lo demás es NaN.
function aPesos(valor) {
  let n = NaN;
  if (typeof valor === "number") n = valor;
  else if (typeof valor === "string" && /^\d+$/.test(valor.trim())) {
    n = Number(valor.trim());
  }
  return Number.isSafeInteger(n) ? n : NaN;
}

const formatoPesos = (n) => `$${n.toLocaleString("es-CO")}`;

// Traduce un error de axios al hablar con el MS Órdenes
function errorDeOrdenes(error) {
  const status = error.response?.status;
  const mensaje = error.response?.data?.error;

  if (status === 401) {
    return new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
  }
  if (status === 404) {
    return new ErrorDeServicio(404, mensaje || "Orden no encontrada");
  }
  if (status === 409) {
    return new ErrorDeServicio(
      409,
      mensaje || "La orden no se puede facturar en su estado actual",
    );
  }
  if (!error.response) {
    return new ErrorDeServicio(503, "El servicio de órdenes no está disponible");
  }
  return new ErrorDeServicio(502, "Error al consultar el servicio de órdenes");
}

// Además del token de quien hace la petición, manda la clave interna: así Órdenes sabe que
// la llamada viene de Facturación y no directamente del navegador de un usuario.
const opcionesOrdenes = (authorization) => ({
  headers: { Authorization: authorization, "X-Clave-Interna": process.env.INTERNAL_KEY },
  timeout: 5000,
});

async function obtenerOrden(orden_id, authorization) {
  try {
    const respuesta = await axios.get(
      `${process.env.ORDENES_URL}/ordenes/${orden_id}`,
      opcionesOrdenes(authorization),
    );
    if (!respuesta.data || typeof respuesta.data !== "object") {
      throw new ErrorDeServicio(404, "Orden no encontrada");
    }
    return respuesta.data;
  } catch (error) {
    if (error instanceof ErrorDeServicio) throw error;
    throw errorDeOrdenes(error);
  }
}

// Un turno por su id (el ADMIN puede ver cualquiera). Devuelve null si no existe.
async function obtenerTurno(turno_id, authorization) {
  try {
    const respuesta = await axios.get(`${process.env.TURNOS_URL}/turnos/${turno_id}`, {
      headers: { Authorization: authorization },
      timeout: 5000,
    });
    return respuesta.data || null;
  } catch (error) {
    if (error.response?.status === 404) return null;
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de turnos no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar el turno");
  }
}

// Anula en el MS Órdenes una orden ya pagada (queda CANCELADA y libera la mesa).
// Responde bien también si ya estaba anulada: así se puede reintentar sin problema.
async function anularOrdenEnOrdenes(orden_id, authorization) {
  try {
    await axios.post(
      `${process.env.ORDENES_URL}/ordenes/${orden_id}/anular`,
      {},
      opcionesOrdenes(authorization),
    );
  } catch (error) {
    if (error.response?.status === 409) {
      throw new ErrorDeServicio(
        409,
        error.response.data?.error || "La orden no se puede anular en su estado actual",
      );
    }
    throw errorDeOrdenes(error);
  }
}

// Cambia un producto de una orden ya pagada por otro (el pedido vuelve a preparación).
// Devuelve lo que responde órdenes: precios, diferencia, estado nuevo... Los errores de la
// petición (400, 404, 409) y los de productos (502, 503) llegan con su mensaje.
async function cambiarProductoEnOrdenes(orden_id, datos, authorization) {
  try {
    const respuesta = await axios.post(
      `${process.env.ORDENES_URL}/ordenes/${orden_id}/cambiar-producto`,
      datos,
      opcionesOrdenes(authorization),
    );
    return respuesta.data;
  } catch (error) {
    const status = error.response?.status;
    const mensaje = error.response?.data?.error;
    if (mensaje && [400, 404, 409, 502, 503].includes(status)) {
      throw new ErrorDeServicio(status, mensaje);
    }
    throw errorDeOrdenes(error);
  }
}

// Turno abierto de quien cobra (MS Turnos). Sin turno abierto no se puede cobrar:
// así todo el dinero queda dentro de un cierre de caja.
async function obtenerTurnoAbierto(authorization) {
  try {
    const respuesta = await axios.get(`${process.env.TURNOS_URL}/turnos/actual`, {
      headers: { Authorization: authorization },
      timeout: 5000,
    });
    return respuesta.data?.turno || null;
  } catch (error) {
    if (error.response?.status === 401) {
      throw new ErrorDeServicio(401, "La sesión expiró, inicia sesión de nuevo");
    }
    if (!error.response) {
      throw new ErrorDeServicio(503, "El servicio de turnos no está disponible");
    }
    console.error(error.response?.data || error.message);
    throw new ErrorDeServicio(502, "Error al consultar el turno");
  }
}

module.exports = {
  METODOS_VALIDOS,
  MAX_PESOS,
  ErrorDeServicio,
  aPesos,
  formatoPesos,
  errorDeOrdenes,
  opcionesOrdenes,
  obtenerOrden,
  obtenerTurno,
  obtenerTurnoAbierto,
  anularOrdenEnOrdenes,
  cambiarProductoEnOrdenes,
};
