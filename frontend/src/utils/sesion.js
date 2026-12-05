// La sesión es corta: el token dura 15 minutos y se renueva solo mientras la app está abierta.
// Estas funciones solo leen la fecha de vencimiento que trae el propio token.

// Cada cuánto se revisa si toca renovar (y también al volver a la pestaña)
export const INTERVALO_REVISION_MS = 60 * 1000;

// Se renueva cuando faltan 5 minutos o menos (de 15)
export const SEGUNDOS_PARA_RENOVAR = 5 * 60;

// Segundos que le quedan al token, o null si no se puede leer
export const segundosRestantes = (token, ahoraMs = Date.now()) => {
  try {
    const carga = token?.split(".")[1];
    if (!carga) return null;
    const { exp } = JSON.parse(atob(carga.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof exp === "number" ? exp - ahoraMs / 1000 : null;
  } catch {
    return null;
  }
};

// true si el token es legible y ya le falta poco (o ya venció: el servidor dirá si aún se puede)
export const debeRenovar = (token, ahoraMs = Date.now()) => {
  const restantes = segundosRestantes(token, ahoraMs);
  return restantes !== null && restantes <= SEGUNDOS_PARA_RENOVAR;
};
