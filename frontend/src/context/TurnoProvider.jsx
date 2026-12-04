import { useState, useEffect, useCallback, useMemo } from "react";
import { TurnoContext } from "./TurnoContext";
import { obtenerTurnoActual } from "../API/turnosApi";
import ModalAbrirTurno from "../components/turno/ModalAbrirTurno";
import ModalCerrarTurno from "../components/turno/ModalCerrarTurno";

// Guarda el turno del usuario y muestra las ventanas de abrir y cerrar turno,
// para poder usarlas desde el menú, la barra o la pantalla de cobro.
function TurnoProvider({ children }) {
  const [estado, setEstado] = useState({ turno: null, cargando: true });
  const [dialogo, setDialogo] = useState(null); // null | "abrir" | "cerrar"

  const refrescar = useCallback(async () => {
    try {
      setEstado({ turno: await obtenerTurnoActual(), cargando: false });
    } catch {
      setEstado((anterior) => ({ ...anterior, cargando: false }));
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(refrescar, 0);
    // abrirTurno / cerrarTurno avisan con este evento
    window.addEventListener("turno-cambiado", refrescar);
    return () => {
      clearTimeout(primeraCarga);
      window.removeEventListener("turno-cambiado", refrescar);
    };
  }, [refrescar]);

  const valor = useMemo(
    () => ({
      ...estado,
      refrescar,
      abrirDialogoAbrir: () => setDialogo("abrir"),
      abrirDialogoCerrar: () => setDialogo("cerrar"),
    }),
    [estado, refrescar],
  );

  return (
    <TurnoContext.Provider value={valor}>
      {children}
      {dialogo === "abrir" && <ModalAbrirTurno onCerrar={() => setDialogo(null)} />}
      {dialogo === "cerrar" && <ModalCerrarTurno onCerrar={() => setDialogo(null)} />}
    </TurnoContext.Provider>
  );
}

export default TurnoProvider;
