import { useState, useEffect, useCallback } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { obtenerTurnoActual } from "../API/turnosApi";

// Enlace "Turno" de la barra superior: un punto verde si hay turno abierto y ámbar si no.
// Se actualiza al cambiar de pantalla y cuando se abre o se cierra un turno.
function EnlaceTurno({ claseEnlace }) {
  const { pathname } = useLocation();
  const [abierto, setAbierto] = useState(null); // null = todavía no se sabe

  const consultar = useCallback(async () => {
    try {
      setAbierto(Boolean(await obtenerTurnoActual()));
    } catch {
      setAbierto(null);
    }
  }, []);

  useEffect(() => {
    const pronto = setTimeout(consultar, 0);
    window.addEventListener("turno-cambiado", consultar);
    return () => {
      clearTimeout(pronto);
      window.removeEventListener("turno-cambiado", consultar);
    };
  }, [consultar, pathname]);

  const punto =
    abierto === null ? "bg-slate-300" : abierto ? "bg-emerald-500" : "bg-amber-500";
  const texto = abierto === null ? "Turno" : abierto ? "Turno abierto" : "Sin turno";

  return (
    <NavLink to="/turno" className={(estado) => `${claseEnlace(estado)} flex items-center gap-2`}>
      <span className={`h-2.5 w-2.5 rounded-full ${punto}`} />
      {texto}
    </NavLink>
  );
}

export default EnlaceTurno;
