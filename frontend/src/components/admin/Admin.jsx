import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import AdminProductos from "./AdminProductos";
import AdminUsuarios from "./AdminUsuarios";
import AdminMesas from "./AdminMesas";
import VentasYGastos from "./ventasgastos/VentasYGastos";
import AdminTurnos from "./AdminTurnos";
import AdminAnulaciones from "./AdminAnulaciones";
import AdminAuditoria from "./AdminAuditoria";
import { SECCIONES_ADMIN } from "./secciones";

// Panel de administración: se navega con el menú hamburguesa de la barra superior
function Admin() {
  const { pathname } = useLocation();
  const seccion =
    SECCIONES_ADMIN.find((s) => pathname.startsWith(`/admin/${s.ruta}`)) ||
    SECCIONES_ADMIN[0];
  const Icono = seccion.icono;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
          <Icono className="h-6 w-6" />
          {seccion.nombre}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Administración · {seccion.detalle}
        </p>
      </div>

      <Routes>
        <Route index element={<Navigate to="productos" replace />} />
        <Route path="productos" element={<AdminProductos />} />
        <Route path="usuarios" element={<AdminUsuarios />} />
        <Route path="mesas" element={<AdminMesas />} />
        <Route path="turnos" element={<AdminTurnos />} />
        <Route path="ventas-gastos" element={<VentasYGastos />} />
        {/* Las secciones Ventas y Gastos se juntaron: los enlaces viejos llevan a la nueva */}
        <Route path="ventas" element={<Navigate to="/admin/ventas-gastos" replace />} />
        <Route path="gastos" element={<Navigate to="/admin/ventas-gastos" replace />} />
        <Route path="anulaciones" element={<AdminAnulaciones />} />
        <Route path="auditoria" element={<AdminAuditoria />} />
        <Route path="*" element={<Navigate to="productos" replace />} />
      </Routes>
    </div>
  );
}

export default Admin;
