import { crearCliente, errorDeApi } from "./http";

const api = crearCliente(import.meta.env.VITE_API_INVENTARIO || "http://localhost:3006");

const pedir = (promesa, mensaje) =>
  promesa.then(({ data }) => data).catch((error) => {
    throw errorDeApi(error, mensaje);
  });

// Insumos: [{ id, nombre, unidad, tipo: COMPRADO|PRODUCIDO, stock, minimo, costo_promedio, valor, activo, estado: OK|BAJO|AGOTADO }]
export const obtenerInsumos = (todos = false) =>
  pedir(api.get("/inventario/insumos", { params: todos ? { todos: 1 } : {} }), "No se pudo consultar el inventario");

// Cuántos insumos están agotados o bajos: { agotados, bajos, lista }
export const obtenerAvisosInventario = () =>
  pedir(api.get("/inventario/avisos"), "No se pudieron consultar los avisos de inventario");

// cuerpo: { nombre, unidad, tipo?, minimo? }
export const crearInsumo = (cuerpo) => pedir(api.post("/inventario/insumos", cuerpo), "No se pudo crear el insumo");

// cambios: { nombre?, unidad?, minimo?, activo? }
export const actualizarInsumo = (id, cambios) =>
  pedir(api.patch(`/inventario/insumos/${id}`, cambios), "No se pudo actualizar el insumo");

// Eliminar un insumo. Si nunca se usó se borra; si ya tiene historial se archiva (sale de las existencias y se
// restaura con actualizarInsumo(id, { activo: true })). Si está en alguna receta responde 409.
// { eliminado, archivado, mensaje, insumo? }
export const eliminarInsumo = (id) => pedir(api.delete(`/inventario/insumos/${id}`), "No se pudo eliminar el insumo");

// { insumo, movimientos: [{ id, tipo, cantidad (con signo), stock_despues, costo_total, motivo, usuario_nombre, creado_en }] }
export const obtenerHistorial = (id, filtros = {}) =>
  pedir(api.get(`/inventario/insumos/${id}/movimientos`, { params: filtros }), "No se pudo consultar el historial");

// cuerpo: { insumo_id, cantidad, costo_total, nota? }
export const registrarEntrada = (cuerpo) =>
  pedir(api.post("/inventario/entradas", cuerpo), "No se pudo registrar la entrada");

// Anula un ingreso (compra): resta lo que entró y quita su gasto. El motivo es obligatorio.
// Devuelve { despues, insumo, gasto: { estado: QUITADO | YA_NO_ESTABA | NINGUNO | SIN_VINCULO | ERROR, aviso? } }
export const anularIngreso = (movimientoId, motivo) =>
  pedir(api.post(`/inventario/movimientos/${movimientoId}/anular`, { motivo }), "No se pudo anular el ingreso");

// cuerpo: { insumo_id, cantidad, motivo }
export const registrarMerma = (cuerpo) =>
  pedir(api.post("/inventario/mermas", cuerpo), "No se pudo registrar la merma");

// cuerpo: { origen_id, cantidad_usada, resultado_id, cantidad_obtenida, peso_por_unidad?, notas? }
export const registrarProduccion = (cuerpo) =>
  pedir(api.post("/inventario/producciones", cuerpo), "No se pudo registrar la producción");

export const obtenerProducciones = () =>
  pedir(api.get("/inventario/producciones"), "No se pudieron consultar las producciones");

// cuerpo: { items: [{ insumo_id, contado }], nota? } -> { cambios: [{ insumo_id, nombre, unidad, antes, contado, diferencia }] }
export const registrarConteo = (cuerpo) =>
  pedir(api.post("/inventario/conteos", cuerpo), "No se pudo registrar el conteo");

// [{ producto_id, costo, ingredientes: [{ insumo_id, nombre, unidad, cantidad, costo }] }]
export const obtenerRecetas = () => pedir(api.get("/inventario/recetas"), "No se pudieron consultar las recetas");

// ingredientes: [{ insumo_id, cantidad }] (lista vacía = sin receta)
export const guardarReceta = (productoId, ingredientes) =>
  pedir(api.put(`/inventario/recetas/${productoId}`, { ingredientes }), "No se pudo guardar la receta");
