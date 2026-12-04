import DiferenciaCaja from "./DiferenciaCaja";
import { DENOMINACIONES } from "../utils/denominaciones";
import { formatoPesos } from "../utils/formato";

const hora = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const Fila = ({ titulo, valor, fuerte = false }) => (
  <p className="flex justify-between gap-3 text-sm">
    <span className="text-slate-500">{titulo}</span>
    <span className={`tabular-nums ${fuerte ? "font-black text-slate-900" : "font-semibold text-slate-800"}`}>
      {valor}
    </span>
  </p>
);

// Foto de un turno ya cerrado: ventas por método, cuadre del efectivo y conteo de billetes
function ResumenCierre({ turno }) {
  const conteo = turno.conteo_cierre || {};
  const lineas = DENOMINACIONES.filter((d) => Number(conteo[d.valor]) > 0);

  return (
    <div className="space-y-4">
      <div className="space-y-1.5 rounded-xl border border-slate-200 p-4">
        <Fila titulo="Cajero" valor={turno.usuario_nombre} />
        <Fila titulo="Abierto" valor={hora(turno.abierto_en)} />
        <Fila titulo="Cerrado" valor={turno.cerrado_en ? hora(turno.cerrado_en) : "—"} />
        {turno.cerrado_por && turno.cerrado_por !== turno.usuario_nombre && (
          <Fila titulo="Cerrado por" valor={turno.cerrado_por} />
        )}
      </div>

      <div className="space-y-1.5 rounded-xl border border-slate-200 p-4">
        <Fila titulo="Facturas" valor={turno.facturas ?? 0} />
        <Fila titulo="Efectivo" valor={formatoPesos(turno.ventas_efectivo || 0)} />
        <Fila titulo="Tarjeta" valor={formatoPesos(turno.ventas_tarjeta || 0)} />
        <Fila titulo="Transferencia" valor={formatoPesos(turno.ventas_transferencia || 0)} />
        <Fila titulo="Propinas (incluidas)" valor={formatoPesos(turno.total_propinas || 0)} />
        <div className="border-t border-slate-100 pt-1.5">
          <Fila titulo="Total vendido" valor={formatoPesos(turno.total_ventas || 0)} fuerte />
        </div>
      </div>

      <div className="space-y-1.5 rounded-xl border border-slate-200 p-4">
        <Fila titulo="Base de apertura" valor={formatoPesos(turno.base_efectivo)} />
        <Fila
          titulo={turno.incluye_base ? "Esperado (base + efectivo)" : "Esperado (solo efectivo vendido)"}
          valor={formatoPesos(turno.efectivo_esperado || 0)}
        />
        <Fila titulo="Contado" valor={formatoPesos(turno.efectivo_contado || 0)} />
        <div className="flex items-center justify-between border-t border-slate-100 pt-2">
          <span className="text-sm font-semibold text-slate-700">Resultado</span>
          <DiferenciaCaja diferencia={turno.diferencia || 0} />
        </div>
      </div>

      {lineas.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Efectivo contado
          </p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {lineas.map((d) => (
              <p key={d.valor} className="flex justify-between">
                <span className="text-slate-500">
                  {conteo[d.valor]} × {formatoPesos(d.valor)}
                </span>
                <span className="tabular-nums font-semibold text-slate-800">
                  {formatoPesos(conteo[d.valor] * d.valor)}
                </span>
              </p>
            ))}
          </div>
        </div>
      )}

      {turno.notas && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          <span className="font-semibold text-slate-800">Notas: </span>
          {turno.notas}
        </p>
      )}
    </div>
  );
}

export default ResumenCierre;
