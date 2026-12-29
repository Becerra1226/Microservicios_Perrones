// Las acciones que se anotan en la auditoría, con un nombre legible, agrupadas para el filtro.
// El código es el mismo que anota el servidor. Los marcados `sensible` (dinero, borrados, accesos)
// se destacan en la lista para que el administrador los vea primero.
export const GRUPOS_AUDITORIA = [
  {
    grupo: "Sesiones y usuarios",
    acciones: [
      { codigo: "SESION_INICIADA", etiqueta: "Inicio de sesión" },
      { codigo: "CUENTA_BLOQUEADA", etiqueta: "Cuenta bloqueada", sensible: true },
      { codigo: "USUARIO_CREADO", etiqueta: "Usuario creado", sensible: true },
      { codigo: "USUARIO_EDITADO", etiqueta: "Usuario editado", sensible: true },
      { codigo: "USUARIO_ELIMINADO", etiqueta: "Usuario eliminado", sensible: true },
      { codigo: "USUARIO_DESBLOQUEADO", etiqueta: "Usuario desbloqueado" },
    ],
  },
  {
    grupo: "Pedidos",
    acciones: [
      { codigo: "PEDIDO_CANCELADO", etiqueta: "Pedido cancelado", sensible: true },
      { codigo: "PRODUCTO_CANCELADO", etiqueta: "Producto cancelado", sensible: true },
      { codigo: "MESAS_CANTIDAD_CAMBIADA", etiqueta: "Cantidad de mesas cambiada" },
    ],
  },
  {
    grupo: "Ventas y devoluciones",
    acciones: [
      { codigo: "SOLICITUD_CREADA", etiqueta: "Solicitud enviada" },
      { codigo: "SOLICITUD_APROBADA", etiqueta: "Solicitud aprobada", sensible: true },
      { codigo: "SOLICITUD_RECHAZADA", etiqueta: "Solicitud rechazada" },
      { codigo: "DEVOLUCION_ENTREGADA", etiqueta: "Devolución entregada", sensible: true },
      { codigo: "CAMBIO_PRODUCTO", etiqueta: "Producto cambiado en una venta", sensible: true },
    ],
  },
  {
    grupo: "Turnos y caja",
    acciones: [
      { codigo: "TURNO_ABIERTO", etiqueta: "Turno abierto" },
      { codigo: "TURNO_CERRADO", etiqueta: "Turno cerrado" },
      { codigo: "MOVIMIENTO_EFECTIVO_REGISTRADO", etiqueta: "Retiro o ingreso de efectivo", sensible: true },
      { codigo: "MOVIMIENTO_EFECTIVO_ELIMINADO", etiqueta: "Retiro o ingreso quitado", sensible: true },
      { codigo: "COMPROBANTE_ELIMINADO", etiqueta: "Comprobante quitado", sensible: true },
    ],
  },
  {
    grupo: "Gastos",
    acciones: [
      { codigo: "GASTO_REGISTRADO", etiqueta: "Gasto registrado" },
      { codigo: "GASTO_ELIMINADO", etiqueta: "Gasto quitado", sensible: true },
      { codigo: "GASTO_SIN_TURNO_ELIMINADO", etiqueta: "Gasto fuera de caja quitado", sensible: true },
      { codigo: "CATEGORIA_GASTO_CREADA", etiqueta: "Categoría de gasto creada" },
      { codigo: "CATEGORIA_GASTO_EDITADA", etiqueta: "Categoría de gasto editada" },
      { codigo: "GASTO_FIJO_CREADO", etiqueta: "Gasto fijo creado" },
      { codigo: "GASTO_FIJO_EDITADO", etiqueta: "Gasto fijo editado" },
      { codigo: "GASTO_FIJO_VALOR_CAMBIADO", etiqueta: "Valor de un gasto fijo cambiado" },
      { codigo: "GASTO_FIJO_TERMINADO", etiqueta: "Gasto fijo terminado" },
      { codigo: "GASTO_FIJO_ELIMINADO", etiqueta: "Gasto fijo borrado", sensible: true },
    ],
  },
  {
    grupo: "Inventario",
    acciones: [
      { codigo: "INSUMO_CREADO", etiqueta: "Insumo creado" },
      { codigo: "INSUMO_EDITADO", etiqueta: "Insumo editado" },
      { codigo: "INSUMO_ELIMINADO", etiqueta: "Insumo eliminado", sensible: true },
      { codigo: "INSUMO_ARCHIVADO", etiqueta: "Insumo archivado" },
      { codigo: "INGRESO_REGISTRADO", etiqueta: "Ingreso de inventario" },
      { codigo: "INGRESO_ANULADO", etiqueta: "Ingreso anulado", sensible: true },
      { codigo: "MERMA_REGISTRADA", etiqueta: "Merma registrada" },
      { codigo: "PRODUCCION_REGISTRADA", etiqueta: "Producción registrada" },
      { codigo: "CONTEO_REGISTRADO", etiqueta: "Conteo de inventario" },
      { codigo: "RECETA_GUARDADA", etiqueta: "Receta guardada" },
    ],
  },
  {
    grupo: "Productos del menú",
    acciones: [
      { codigo: "PRODUCTO_CREADO", etiqueta: "Producto creado" },
      { codigo: "PRODUCTO_EDITADO", etiqueta: "Producto editado" },
      { codigo: "PRODUCTO_ELIMINADO", etiqueta: "Producto eliminado", sensible: true },
    ],
  },
];

const TODAS = GRUPOS_AUDITORIA.flatMap((g) => g.acciones);
const POR_CODIGO = Object.fromEntries(TODAS.map((a) => [a.codigo, a]));

// Nombre legible de una acción. Si el código no está en la lista (una acción nueva del servidor),
// se muestra el código con espacios en lugar de guiones bajos.
export const etiquetaDeAccion = (codigo) =>
  POR_CODIGO[codigo]?.etiqueta ||
  String(codigo || "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

export const esAccionSensible = (codigo) => Boolean(POR_CODIGO[codigo]?.sensible);

// Fecha y hora con año (el registro puede abarcar meses)
export const fechaHoraAuditoria = (fecha) =>
  fecha
    ? new Date(fecha).toLocaleString("es-CO", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export const REGISTROS_POR_PAGINA = 50;
