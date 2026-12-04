import { Package, Users, LayoutGrid, Receipt } from "lucide-react";

// Secciones del panel de administración (se usan también para el título de cada página)
export const SECCIONES_ADMIN = [
  { ruta: "productos", nombre: "Productos", detalle: "Crear, editar y marcar agotados", icono: Package },
  { ruta: "usuarios", nombre: "Usuarios", detalle: "Cajeros y administradores", icono: Users },
  { ruta: "mesas", nombre: "Mesas", detalle: "Cantidad de mesas del salón", icono: LayoutGrid },
  { ruta: "ventas", nombre: "Ventas", detalle: "Resumen por día o rango", icono: Receipt },
];
