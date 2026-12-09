import { useState, useEffect } from "react";
import { Menu, X, LogOut, Wallet, LockOpen, Lock, Receipt, Boxes } from "lucide-react";
import ItemMenu from "./ItemMenu";
import { listarSolicitudes, obtenerPorEntregar } from "../API/facturacionApi";
import { obtenerAvisosInventario } from "../API/inventarioApi";
import { SECCIONES_ADMIN } from "./admin/secciones";
import { useTurno } from "../context/TurnoContext";
import { etiquetaDeRol } from "../utils/rol";

// Botón hamburguesa + panel lateral: turno (abrir o cerrar), administración (solo ADMIN)
// y, abajo del todo, cerrar sesión.
function MenuLateral({ usuario, esAdmin, esMesero = false, onLogout }) {
  const [abierto, setAbierto] = useState(false);
  const { turno, abrirDialogoAbrir, abrirDialogoCerrar } = useTurno();
  // Avisos: el ADMIN ve cuántas solicitudes esperan su respuesta; el cajero, cuántas devoluciones
  // aprobadas faltan por entregar al cliente (de cualquier turno: el dinero está apartado en la caja)
  const [avisos, setAvisos] = useState({ pendientes: 0, porDevolver: 0 });
  // Cuántos insumos están agotados o bajos (también lo ven cajero y admin)
  const [insumosEnAlerta, setInsumosEnAlerta] = useState(0);

  useEffect(() => {
    // El mesero no tiene avisos de caja
    if (esMesero) return undefined;
    let activo = true;
    const consultar = async () => {
      try {
        if (esAdmin) {
          const filas = await listarSolicitudes({ estado: "PENDIENTE" });
          if (activo) setAvisos({ pendientes: filas.length, porDevolver: 0 });
        } else {
          const { cantidad } = await obtenerPorEntregar();
          if (activo) setAvisos({ pendientes: 0, porDevolver: cantidad });
        }
      } catch {
        // sin conexión: simplemente no se muestra el aviso
      }
      try {
        const { agotados, bajos } = await obtenerAvisosInventario();
        if (activo) setInsumosEnAlerta(agotados + bajos);
      } catch {
        // el inventario es un extra: si no responde, no se muestra el aviso
      }
    };
    const primera = setTimeout(consultar, 0);
    const temporizador = setInterval(consultar, 30000);
    return () => {
      activo = false;
      clearTimeout(primera);
      clearInterval(temporizador);
    };
  }, [esAdmin, esMesero, abierto]);

  const totalAvisos = avisos.pendientes + avisos.porDevolver + insumosEnAlerta;

  // Escape cierra el panel
  useEffect(() => {
    if (!abierto) return undefined;
    const alTeclear = (e) => e.key === "Escape" && setAbierto(false);
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto]);

  const cerrarMenu = () => setAbierto(false);

  // Cierra el panel y luego hace la acción (así la ventana no queda detrás del menú)
  const luego = (accion) => () => {
    setAbierto(false);
    accion();
  };

  return (
    <>
      <button
        onClick={() => setAbierto(true)}
        aria-label="Abrir menú"
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
      >
        <Menu className="h-5 w-5" />
        Menú
        {totalAvisos > 0 && (
          <span className="rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">{totalAvisos}</span>
        )}
      </button>

      {abierto && (
        <div className="fixed inset-0 z-50 flex">
          <aside className="flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate font-bold text-slate-900">{usuario.nombre || "Usuario"}</p>
                <p className="text-xs text-slate-400">{etiquetaDeRol(esAdmin ? "ADMIN" : esMesero ? "MESERO" : "CAJERO")}</p>
              </div>
              <button
                onClick={cerrarMenu}
                aria-label="Cerrar menú"
                className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-5 overflow-y-auto p-3">
              {!esMesero && (
              <div className="space-y-1">
                <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Mi caja
                </p>
                {turno ? (
                  <ItemMenu
                    icono={Lock}
                    titulo="Cerrar turno"
                    detalle="Contar la caja y cuadrar"
                    onClick={luego(abrirDialogoCerrar)}
                  />
                ) : (
                  <ItemMenu
                    icono={LockOpen}
                    titulo="Abrir turno"
                    detalle="Contar la base y empezar a cobrar"
                    onClick={luego(abrirDialogoAbrir)}
                  />
                )}
                <ItemMenu
                  icono={Receipt}
                  titulo="Gastos y efectivo"
                  detalle="Gastos, retiros e ingresos de la caja"
                  to="/gastos"
                  onClick={cerrarMenu}
                />
                <ItemMenu
                  icono={Wallet}
                  titulo="Mi turno y ventas"
                  detalle="Ventas, comprobantes y cierres"
                  to="/turno"
                  onClick={cerrarMenu}
                  insignia={avisos.porDevolver}
                />
                <ItemMenu
                  icono={Boxes}
                  titulo="Inventario"
                  detalle="Insumos, compras, producción y recetas"
                  to="/inventario"
                  onClick={cerrarMenu}
                  insignia={insumosEnAlerta}
                />
              </div>
              )}

              {esAdmin && (
                <div className="space-y-1">
                  <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Administración
                  </p>
                  {SECCIONES_ADMIN.map(({ ruta, nombre, detalle, icono }) => (
                    <ItemMenu
                      key={ruta}
                      icono={icono}
                      titulo={nombre}
                      detalle={detalle}
                      to={`/admin/${ruta}`}
                      onClick={cerrarMenu}
                      insignia={ruta === "anulaciones" ? avisos.pendientes : 0}
                    />
                  ))}
                </div>
              )}
            </nav>

            <div className="border-t border-slate-200 p-3">
              <ItemMenu icono={LogOut} titulo="Cerrar sesión" onClick={luego(onLogout)} peligro />
            </div>
          </aside>
          {/* Fondo oscuro: tocar fuera cierra el panel */}
          <div className="flex-1 bg-slate-900/40" onClick={cerrarMenu} />
        </div>
      )}
    </>
  );
}

export default MenuLateral;
