// Formatos y utilidades pequeñas que comparten las pantallas

export const formatoPesos = (valor) =>
  `$${Number(valor).toLocaleString("es-CO")}`;

// El mensaje de un error, venga como Error, como texto o como cualquier otra cosa
export const mensajeDe = (err) =>
  typeof err === "string" ? err : err?.message || "Ocurrió un error";

// Fecha de hoy (o desplazada N días) como AAAA-MM-DD en la hora local del navegador
export function fechaLocal(diasAtras = 0) {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() - diasAtras);
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

// El producto se vende salvo que venga marcado como agotado (disponible = 0).
// Si el servidor aún no manda el campo, se considera disponible.
export const estaDisponible = (producto) =>
  producto.disponible !== 0 && producto.disponible !== false;
