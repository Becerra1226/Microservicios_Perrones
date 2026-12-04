import { createContext, useContext } from "react";

// Estado del turno de quien tiene la sesión y acciones para abrir/cerrar desde cualquier pantalla
export const TurnoContext = createContext({
  turno: null,
  cargando: true,
  refrescar: () => {},
  abrirDialogoAbrir: () => {},
  abrirDialogoCerrar: () => {},
});

export const useTurno = () => useContext(TurnoContext);
