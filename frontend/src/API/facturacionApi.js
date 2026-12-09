import { crearCliente, errorDeApi } from "./http";

// Base URL configurada en el .env
const apiFacturacion = crearCliente(
  import.meta.env.VITE_API_FACTURACION_URL || "http://localhost:3004",
);

export const crearFactura = async (payload, idempotencyKey) => {
  try {
    const response = await apiFacturacion.post("/facturas", payload, {
      headers: {
        "Idempotency-Key": idempotencyKey, // Header obligatorio según tu middleware
      },
    });
    return response.data;
  } catch (error) {
    console.error("Error al crear factura:", error.response?.data || error);
    // Se conserva el código HTTP para que la pantalla sepa si puede reintentar
    throw Object.assign(
      new Error(error.response?.data?.error || "Error al procesar la facturación"),
      { status: error.response?.status },
    );
  }
};

// Resumen de ventas entre dos fechas AAAA-MM-DD (solo ADMIN). Con usuarioId, solo lo que cobró ese cajero.
export const obtenerResumenVentas = async (desde, hasta, usuarioId) => {
  try {
    const response = await apiFacturacion.get("/reportes/resumen", {
      params: { desde, hasta, ...(usuarioId ? { usuario_id: usuarioId } : {}) },
    });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "Error al obtener el resumen de ventas");
  }
};

// Ventas día por día entre dos fechas (solo ADMIN): { desde, hasta, dias: [{ fecha, facturas, ventas, propinas, devuelto }] }
export const obtenerVentasPorDia = async (desde, hasta) => {
  try {
    const response = await apiFacturacion.get("/reportes/por-dia", { params: { desde, hasta } });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "Error al obtener las ventas por día");
  }
};

// Ventas de un turno (el ADMIN ve cualquiera; un cajero, lo que cobró él)
export const obtenerVentasDelTurno = async (turnoId) => {
  try {
    const response = await apiFacturacion.get(`/reportes/turno/${turnoId}`);
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "Error al obtener las ventas del turno");
  }
};

// La factura de una orden: { id, codigo, orden_id, total, estado }
export const obtenerFacturaDeOrden = async (ordenId) => {
  try {
    const response = await apiFacturacion.get(`/facturas/orden/${ordenId}`);
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo consultar la factura de la orden");
  }
};

// ---- Anulaciones, cambios de método de pago y devoluciones ----

// cuerpo: { factura_id, tipo: ANULACION | CAMBIO_METODO | DEVOLUCION_PARCIAL, motivo,
//           pagos?: [{ metodo_pago, valor }], items?: [{ detalle_id, cantidad }] }
export const crearSolicitud = async (cuerpo) => {
  try {
    const response = await apiFacturacion.post("/solicitudes", cuerpo);
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo enviar la solicitud");
  }
};

// filtros: { estado, turno_id, factura_id, por_devolver: 1 }. El ADMIN ve todas; un cajero, las suyas
export const listarSolicitudes = async (filtros = {}) => {
  try {
    const response = await apiFacturacion.get("/solicitudes", { params: filtros });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar las solicitudes");
  }
};

// Devoluciones aprobadas que todavía no se entregan al cliente (de cualquier turno), con su total:
// ese dinero queda apartado en la caja. Lo ven todos. Devuelve { cantidad, total, lista }
export const obtenerPorEntregar = async () => {
  try {
    const response = await apiFacturacion.get("/solicitudes/por-entregar");
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar las devoluciones por entregar");
  }
};

// Solo ADMIN. cuerpo: { valor_devolver?, nota? }
export const aprobarSolicitud = async (id, cuerpo = {}) => {
  try {
    const response = await apiFacturacion.post(`/solicitudes/${id}/aprobar`, cuerpo);
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo aprobar la solicitud");
  }
};

// Solo ADMIN. La nota (por qué se rechaza) es obligatoria
export const rechazarSolicitud = async (id, nota) => {
  try {
    const response = await apiFacturacion.post(`/solicitudes/${id}/rechazar`, { nota });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo rechazar la solicitud");
  }
};

// El cajero confirma que ya le dio el dinero al cliente. metodo: EFECTIVO | TARJETA | TRANSFERENCIA
export const confirmarDevolucion = async (id, metodo_devolucion) => {
  try {
    const response = await apiFacturacion.post(`/solicitudes/${id}/devolver`, { metodo_devolucion });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo confirmar la devolución");
  }
};

// Cambia un producto de una venta ya pagada por otro. El cajero lo hace al instante: el pedido
// vuelve a preparación, y el excedente se cobra o la diferencia se entrega en su turno.
// cuerpo: { detalle_id, producto_id, cantidad?, motivo, metodo_pago?, referencia? }
// referencia: la genera la pantalla; si el mismo cambio llega dos veces, solo se registra uno.
export const cambiarProducto = async (facturaId, cuerpo) => {
  try {
    const response = await apiFacturacion.post(`/facturas/${facturaId}/cambio-producto`, cuerpo);
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudo cambiar el producto");
  }
};

// Cambios de producto. filtros: { desde, hasta, turno_id, factura_id }. El ADMIN ve todos; un cajero, los suyos.
// Devuelve { cantidad, excedente, devuelto, lista }
export const listarCambios = async (filtros = {}) => {
  try {
    const response = await apiFacturacion.get("/cambios", { params: filtros });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "No se pudieron consultar los cambios de producto");
  }
};

// Lo que cobró quien tiene la sesión abierta: hoy, o entre dos fechas AAAA-MM-DD (máximo 31 días)
export const obtenerMisVentas = async (desde, hasta) => {
  try {
    const response = await apiFacturacion.get("/reportes/mis-ventas", {
      params: desde && hasta ? { desde, hasta } : {},
    });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "Error al obtener tus ventas del día");
  }
};
