import { useState, useEffect } from "react";
import { NavLink } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { SECCIONES_ADMIN } from "./secciones";

const claseItem = ({ isActive }) =>
  `flex items-center gap-3 rounded-xl px-3 py-3 transition-colors ${
    isActive
      ? "bg-slate-900 text-white"
      : "text-slate-700 hover:bg-slate-100"
  }`;

// Botón hamburguesa + panel lateral con las categorías de administración
function MenuAdmin() {
  const [abierto, setAbierto] = useState(false);

  // Escape cierra el panel
  useEffect(() => {
    if (!abierto) return undefined;
    const alTeclear = (e) => e.key === "Escape" && setAbierto(false);
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto]);

  return (
    <>
      <button
        onClick={() => setAbierto(true)}
        aria-label="Abrir menú de administración"
        className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
      >
        <Menu className="h-5 w-5" />
        Menú
      </button>

      {abierto && (
        <div className="fixed inset-0 z-50 flex">
          <aside className="flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <span className="text-lg font-bold text-slate-900">Administración</span>
              <button
                onClick={() => setAbierto(false)}
                aria-label="Cerrar menú"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {SECCIONES_ADMIN.map(({ ruta, nombre, detalle, icono: Icono }) => (
                <NavLink
                  key={ruta}
                  to={`/admin/${ruta}`}
                  onClick={() => setAbierto(false)}
                  className={claseItem}
                >
                  <Icono className="h-5 w-5 shrink-0" />
                  <span>
                    <span className="block text-sm font-semibold">{nombre}</span>
                    <span className="block text-xs opacity-70">{detalle}</span>
                  </span>
                </NavLink>
              ))}
            </nav>
          </aside>
          {/* Fondo oscuro: tocar fuera cierra el panel */}
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setAbierto(false)}
          />
        </div>
      )}
    </>
  );
}

export default MenuAdmin;
