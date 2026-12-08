// El rol de quien tiene la sesión: ADMIN, CAJERO o MESERO.
// El mesero solo toma pedidos de mesa (no cobra, no abre turno, no ve ventas); lo que el
// servidor no le permite tampoco se le muestra.
import { obtenerUsuarioSesion } from "../API/http";

// Lee el rol de la sesión. Si la sesión se guardó antes de que el login
// devolviera el rol, lo sacamos del propio token (JWT) para no depender de eso.
export const rolDeSesion = (usuario) => {
  if (usuario?.rol) return usuario.rol;
  try {
    const carga = usuario?.token?.split(".")[1];
    if (!carga) return null;
    const json = atob(carga.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json).rol || null;
  } catch {
    return null;
  }
};

export const esMesero = () => rolDeSesion(obtenerUsuarioSesion()) === "MESERO";

// Cómo se llama el rol en pantalla (el cajero se llama "Caja" en la barra de arriba)
export const etiquetaDeRol = (rol) =>
  ({ ADMIN: "Administrador", MESERO: "Mesero" })[rol] || "Cajero";
