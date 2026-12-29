import { Package, Users, LayoutGrid, Wallet, Undo2, Coins, ShieldCheck } from "lucide-react";

// Secciones del panel de administración (se usan también para el título de cada página)
export const SECCIONES_ADMIN = [
  { ruta: "productos", nombre: "Productos", detalle: "Crear, editar y marcar agotados", icono: Package },
  { ruta: "usuarios", nombre: "Usuarios", detalle: "Cajeros y administradores", icono: Users },
  { ruta: "mesas", nombre: "Mesas", detalle: "Cantidad de mesas del salón", icono: LayoutGrid },
  { ruta: "turnos", nombre: "Turnos", detalle: "Aperturas y cierres de caja", icono: Wallet },
  { ruta: "ventas-gastos", nombre: "Ventas y gastos", detalle: "Ventas contra gastos, productos más vendidos, gastos fijos y categorías", icono: Coins },
  { ruta: "anulaciones", nombre: "Anulaciones", detalle: "Aprobar devoluciones, ver cancelaciones y cambios de producto", icono: Undo2 },
  { ruta: "auditoria", nombre: "Auditoría", detalle: "Quién hizo qué y cuándo: anulaciones, retiros, cambios de rol y más", icono: ShieldCheck },
];
