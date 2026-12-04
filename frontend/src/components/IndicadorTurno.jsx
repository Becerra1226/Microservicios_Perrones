import { useTurno } from "../context/TurnoContext";

const hora = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

// Estado del turno en la barra superior, discreto: un punto de color y una frase corta
function IndicadorTurno() {
  const { turno, cargando } = useTurno();

  if (cargando) return <span className="h-2 w-2 rounded-full bg-slate-200" />;

  return (
    <span
      className="flex items-center gap-2 text-xs text-slate-500"
      title={turno ? "Tienes un turno abierto" : "Abre un turno desde el menú para poder cobrar"}
    >
      <span className={`h-2 w-2 rounded-full ${turno ? "bg-emerald-500" : "bg-slate-300"}`} />
      {turno ? `Turno abierto · ${hora(turno.abierto_en)}` : "Sin turno abierto"}
    </span>
  );
}

export default IndicadorTurno;
