import { crearCliente, errorDeApi } from "./http";

// Categorías, gastos fijos y estadísticas de gastos (los sirve el servicio de turnos)
const api = crearCliente(import.meta.env.VITE_API_TURNOS || "http://localhost:3005");

const pedir = (promesa, mensaje) =>
  promesa.then(({ data }) => data).catch((error) => {
    throw errorDeApi(error, mensaje);
  });

// Categorías: [{ id, nombre, activa }]. Cualquier usuario de caja ve las activas; el ADMIN puede pedir todas.
export const obtenerCategorias = (todas = false) =>
  pedir(api.get("/gastos/categorias", { params: todas ? { todas: 1 } : {} }), "No se pudieron consultar las categorías").then(
    (datos) => datos.lista,
  );

export const crearCategoria = (nombre) =>
  pedir(api.post("/gastos/categorias", { nombre }), "No se pudo crear la categoría");

// cambios: { nombre?, activa? }
export const actualizarCategoria = (id, cambios) =>
  pedir(api.patch(`/gastos/categorias/${id}`, cambios), "No se pudo actualizar la categoría");

// { hoy, lista: [{ id, nombre, categoria_id, categoria, valor, periodicidad: MENSUAL|SEMANAL, desde, hasta, vigente }] }
export const obtenerGastosFijos = () => pedir(api.get("/gastos/fijos"), "No se pudieron consultar los gastos fijos");

// cuerpo: { nombre, valor, periodicidad?, categoria_id?, desde? }
export const crearGastoFijo = (cuerpo) => pedir(api.post("/gastos/fijos", cuerpo), "No se pudo crear el gasto fijo");

// cambios: { nombre?, categoria_id? }
export const actualizarGastoFijo = (id, cambios) =>
  pedir(api.patch(`/gastos/fijos/${id}`, cambios), "No se pudo actualizar el gasto fijo");

// El valor nuevo rige desde `desde` (hoy por defecto); lo anterior queda como estaba
export const cambiarValorGastoFijo = (id, valor, desde) =>
  pedir(api.post(`/gastos/fijos/${id}/valor`, { valor, ...(desde ? { desde } : {}) }), "No se pudo cambiar el valor");

// `hasta`: último día en que el gasto aplica (hoy por defecto)
export const terminarGastoFijo = (id, hasta) =>
  pedir(api.post(`/gastos/fijos/${id}/terminar`, hasta ? { hasta } : {}), "No se pudo terminar el gasto fijo");

export const borrarGastoFijo = (id) => pedir(api.delete(`/gastos/fijos/${id}`), "No se pudo borrar el gasto fijo");

// Estadísticas del rango (AAAA-MM-DD): { desde, hasta, dias, variables: { total, cantidad }, fijos: { total },
//   total, por_categoria: [{ categoria_id, nombre, variables, fijos, total, anterior }],
//   por_dia: [{ fecha, variables, fijos, total }], fijos_detalle: [...], anterior: { desde, hasta, total, variables, fijos },
//   lista: [gastos variables del rango; turno_id null = sin turno], lista_completa }
// Quita un gasto sin turno (compra de inventario que no salió de la caja, o dada sin turno abierto)
export const quitarGastoSinTurno = (id) =>
  pedir(api.delete(`/gastos/sin-turno/${id}`), "No se pudo quitar el gasto");

export const obtenerResumenGastos = (desde, hasta) =>
  pedir(api.get("/gastos/resumen", { params: { desde, hasta } }), "No se pudieron calcular las estadísticas de gastos");
