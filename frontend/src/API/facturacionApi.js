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

// Resumen de ventas entre dos fechas AAAA-MM-DD (solo ADMIN)
export const obtenerResumenVentas = async (desde, hasta) => {
  try {
    const response = await apiFacturacion.get("/reportes/resumen", {
      params: { desde, hasta },
    });
    return response.data;
  } catch (error) {
    throw errorDeApi(error, "Error al obtener el resumen de ventas");
  }
};
