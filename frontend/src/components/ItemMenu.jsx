import { NavLink } from "react-router-dom";

// Una opción del menú lateral: es un enlace (con "to") o un botón (con "onClick")
// insignia: un número rojo a la derecha (por ejemplo, cuántas solicitudes esperan respuesta)
function ItemMenu({ icono: Icono, titulo, detalle, to, onClick, peligro = false, insignia = 0 }) {
  const base = "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors";
  const contenido = (
    <>
      <Icono className="h-5 w-5 shrink-0" />
      <span className="flex-1">
        <span className="block text-sm font-semibold">{titulo}</span>
        {detalle && <span className="block text-xs opacity-70">{detalle}</span>}
      </span>
      {insignia > 0 && (
        <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{insignia}</span>
      )}
    </>
  );

  if (to) {
    return (
      <NavLink
        to={to}
        onClick={onClick}
        className={({ isActive }) =>
          `${base} ${isActive ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`
        }
      >
        {contenido}
      </NavLink>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${base} cursor-pointer ${
        peligro ? "text-red-600 hover:bg-red-50" : "text-slate-700 hover:bg-slate-100"
      }`}
    >
      {contenido}
    </button>
  );
}

export default ItemMenu;
