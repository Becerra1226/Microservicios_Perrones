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

// ---- Gastos del turno abierto (imprevistos que salen de la caja o se pagan con otro método) ----
// Todas devuelven { cantidad, total, por_metodo: { EFECTIVO|TARJETA|TRANSFERENCIA: { total, cantidad } },
//                   lista: [{ id, motivo, valor, metodo_pago, registrado_por, creado_en }] }
export const obtenerGastos = async () => {
  try {
    const { data } = await api.get("/turnos/actual/gastos");
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los gastos");
  }
};

// cuerpo: { motivo, valor, metodo_pago? (EFECTIVO por defecto) }
export const agregarGasto = async (cuerpo) => {
  try {
    const { data } = await api.post("/turnos/actual/gastos", cuerpo);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo registrar el gasto");
  }
};

export const borrarGasto = async (id) => {
  try {
    const { data } = await api.delete(`/turnos/actual/gastos/${id}`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo borrar el gasto");
  }
};

// Gastos de un turno cualquiera (ADMIN) o del propio (cajero)
export const obtenerGastosDeTurno = async (id) => {
  try {
    const { data } = await api.get(`/turnos/${id}/gastos`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los gastos del turno");
  }
};

// ---- Retiros e ingresos de efectivo del turno abierto (mueven la caja; no son gastos ni ventas) ----
// Todas devuelven { cantidad, retiros: { total, cantidad }, ingresos: { total, cantidad }, neto,
//                   lista: [{ id, tipo: RETIRO|INGRESO, motivo, valor, registrado_por, creado_en }] }
export const obtenerMovimientosEfectivo = async () => {
  try {
    const { data } = await api.get("/turnos/actual/efectivo");
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los retiros e ingresos de efectivo");
  }
};

// cuerpo: { tipo: "RETIRO" | "INGRESO", motivo, valor }
export const agregarMovimientoEfectivo = async (cuerpo) => {
  try {
    const { data } = await api.post("/turnos/actual/efectivo", cuerpo);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo anotar el movimiento de efectivo");
  }
};

export const borrarMovimientoEfectivo = async (id) => {
  try {
    const { data } = await api.delete(`/turnos/actual/efectivo/${id}`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo quitar el movimiento de efectivo");
  }
};

// Los de un turno cualquiera (ADMIN) o del propio (cajero)
export const obtenerMovimientosDeTurno = async (id) => {
  try {
    const { data } = await api.get(`/turnos/${id}/efectivo`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los retiros e ingresos del turno");
  }
};

// ---- Cancelaciones del turno: { cantidad, total, lista } (pedidos y productos con su motivo) ----
// id: el número de un turno, o "actual" para mi turno abierto
export const obtenerCancelacionesDeTurno = async (id = "actual") => {
  try {
    const { data } = await api.get(id === "actual" ? "/turnos/actual/cancelaciones" : `/turnos/${id}/cancelaciones`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar las cancelaciones del turno");
  }
};

// ---- Cierre guardado: lo que el cajero lleva diligenciado queda en el servidor, ligado al turno ----
// guardarBorrador devuelve { datos, actualizado_en }
export const guardarBorrador = async (datos) => {
  try {
    const { data } = await api.put("/turnos/actual/borrador", { datos });
    return data.borrador;
  } catch (error) {
    throw errorDeApi(error, "No se pudo guardar el avance del cierre");
  }
};

export const descartarBorrador = async () => {
  try {
    await api.delete("/turnos/actual/borrador");
  } catch (error) {
    throw errorDeApi(error, "No se pudo descartar el avance del cierre");
  }
};

// Pedidos abiertos de todos los cajeros (impiden cerrar el turno): { total, pedidos }
export const obtenerPedidosAbiertos = async () => {
  try {
    const { data } = await api.get("/turnos/pedidos-abiertos");
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los pedidos abiertos");
  }
};

// Cuánto debería haber en la caja al abrir (lo que dejó el último cierre): { esperada, anterior }
export const obtenerInfoApertura = async () => {
  try {
    const { data } = await api.get("/turnos/apertura");
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo consultar el fondo de la caja");
  }
};

// cuerpo: { base_efectivo?, conteo?, nota? }
export const abrirTurno = async (cuerpo) => {
  try {
    const { data } = await api.post("/turnos/abrir", cuerpo);
    avisarCambio();
    return data.turno;
  } catch (error) {
    throw errorDeApi(error, "No se pudo abrir el turno");
  }
};

// cuerpo: { conteo, incluye_base, deja_en_caja, notas }
export const cerrarTurno = async (cuerpo) => {
  try {
    const { data } = await api.post("/turnos/cerrar", cuerpo);
    avisarCambio();
    return data.turno;
  } catch (error) {
    throw errorDeApi(error, "No se pudo cerrar el turno");
  }
};

// Sin fechas: los últimos 15. Con desde y hasta (AAAA-MM-DD, máximo 31 días): los de ese rango.
export const obtenerMisTurnos = async (desde, hasta) => {
  try {
    const { data } = await api.get("/turnos/mios", { params: desde && hasta ? { desde, hasta } : {} });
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

// ---- Comprobantes de transferencia del turno abierto ----
// Todas devuelven { cantidad, total, lista: [{ id, valor, creado_en }] }
export const agregarComprobante = async (valor) => {
  try {
    const { data } = await api.post("/turnos/actual/comprobantes", { valor });
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo agregar el comprobante");
  }
};

export const borrarComprobante = async (id) => {
  try {
    const { data } = await api.delete(`/turnos/actual/comprobantes/${id}`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo borrar el comprobante");
  }
};

// Comprobantes de un turno cualquiera (ADMIN) o del propio (cajero)
export const obtenerComprobantesDeTurno = async (id) => {
  try {
    const { data } = await api.get(`/turnos/${id}/comprobantes`);
    return data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los comprobantes");
  }
};
