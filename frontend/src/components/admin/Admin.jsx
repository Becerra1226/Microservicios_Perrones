import { NavLink, Routes, Route, Navigate } from "react-router-dom";
import { Settings } from "lucide-react";
import AdminProductos from "./AdminProductos";
import AdminUsuarios from "./AdminUsuarios";
import AdminMesas from "./AdminMesas";
import AdminVentas from "./AdminVentas";

const SECCIONES = [
  { ruta: "productos", nombre: "Productos" },
  { ruta: "usuarios", nombre: "Usuarios" },
  { ruta: "mesas", nombre: "Mesas" },
  { ruta: "ventas", nombre: "Ventas" },
];

const claseTab = ({ isActive }) =>
  `px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
    isActive
      ? "bg-slate-900 text-white"
      : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
  }`;

// Panel de administración: cada sección es una pestaña con su propia dirección
function Admin() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
          <Settings className="h-6 w-6" />
          Administración
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Productos, usuarios, mesas y ventas del restaurante
        </p>
      </div>

      <nav className="flex flex-wrap gap-1 border-b border-slate-200 pb-3">
        {SECCIONES.map((s) => (
          <NavLink key={s.ruta} to={`/admin/${s.ruta}`} className={claseTab}>
            {s.nombre}
          </NavLink>
        ))}
      </nav>

      <Routes>
        <Route index element={<Navigate to="productos" replace />} />
        <Route path="productos" element={<AdminProductos />} />
        <Route path="usuarios" element={<AdminUsuarios />} />
        <Route path="mesas" element={<AdminMesas />} />
        <Route path="ventas" element={<AdminVentas />} />
        <Route path="*" element={<Navigate to="productos" replace />} />
      </Routes>
    </div>
  );
}

export default Admin;
