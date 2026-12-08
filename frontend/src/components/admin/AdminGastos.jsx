import { useState } from "react";
import EstadisticasGastos from "./gastos/EstadisticasGastos";
import GastosFijos from "./gastos/GastosFijos";
import CategoriasGasto from "./gastos/CategoriasGasto";

const PESTANAS = [
  { clave: "estadisticas", texto: "Estadísticas" },
  { clave: "fijos", texto: "Gastos fijos" },
  { clave: "categorias", texto: "Categorías" },
];

// Gastos del negocio: estadísticas por periodo, gastos fijos (arriendo, nómina, servicios) y la lista de
// categorías con que los cajeros clasifican los gastos del turno.
function AdminGastos() {
  const [pestana, setPestana] = useState("estadisticas");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {PESTANAS.map((p) => (
          <button
            key={p.clave}
            type="button"
            onClick={() => setPestana(p.clave)}
            aria-pressed={pestana === p.clave}
            className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium ${
              pestana === p.clave ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            {p.texto}
          </button>
        ))}
      </div>

      {pestana === "estadisticas" && <EstadisticasGastos />}
      {pestana === "fijos" && <GastosFijos />}
      {pestana === "categorias" && <CategoriasGasto />}
    </div>
  );
}

export default AdminGastos;
