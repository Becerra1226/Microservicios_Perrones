import { Printer } from "lucide-react";
import DiferenciaCaja from "./DiferenciaCaja";
import { DENOMINACIONES } from "../utils/denominaciones";
import { TEXTOS_COMPROBANTES } from "../utils/comprobantes";
import { TEXTOS_VALOR_DATAFONO } from "../utils/metodosPago";
import { formatoPesos } from "../utils/formato";
import { imprimirCierre } from "../utils/cierreTicket";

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

const Bloque = ({ titulo, children }) => (
  <div className="space-y-1.5 rounded-xl border border-slate-200 p-4">
    {titulo && (
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{titulo}</p>
    )}
    {children}
  </div>
);

// Foto de un turno ya cerrado: apertura, ventas por método, cuadre del efectivo,
// dinero que quedó en la caja, transferencias y conteo de billetes.
// destacarFondo: resalta cuánto quedó en la caja (para mostrarlo justo al cerrar)
// gastos: la lista de gastos del turno (opcional); solo la usa el ticket impreso para sumar por categoría
function ResumenCierre({ turno, destacarFondo = false, gastos = null }) {
  const conteo = turno.conteo_cierre || {};
  const lineas = DENOMINACIONES.filter((d) => Number(conteo[d.valor]) > 0);
  const hayFondo = turno.efectivo_deja !== null && turno.efectivo_deja !== undefined;
  const hayComprobantes = turno.comprobantes_total !== null && turno.comprobantes_total !== undefined;
  const hayDatafono = turno.datafono_total !== null && turno.datafono_total !== undefined;
  const hayDiferenciaApertura =
    turno.diferencia_apertura !== null && turno.diferencia_apertura !== undefined;
  const devolucionesTotal =
    Number(turno.devoluciones_efectivo || 0) +
    Number(turno.devoluciones_tarjeta || 0) +
    Number(turno.devoluciones_transferencia || 0);
  const pendientes = Number(turno.solicitudes_pendientes || 0);
  const gastosTotal =
    Number(turno.gastos_efectivo || 0) + Number(turno.gastos_tarjeta || 0) + Number(turno.gastos_transferencia || 0);
  const retiros = Number(turno.retiros_efectivo || 0);
  const ingresos = Number(turno.ingresos_efectivo || 0);
  const apartadas = Number(turno.devoluciones_apartadas || 0);
  // Lo que debió marcar el datáfono: ventas con tarjeta menos lo devuelto por tarjeta
  const tarjetaNeta = Number(turno.ventas_tarjeta || 0) - Number(turno.devoluciones_tarjeta || 0);

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => imprimirCierre(turno, document, { gastos })}
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        <Printer className="h-4 w-4" />
        Imprimir cierre
      </button>

      {destacarFondo && hayFondo && (
        <div className="rounded-xl bg-slate-900 p-4 text-center text-white">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-300">
            Queda en la caja para el siguiente turno
          </p>
          <p className="mt-1 text-3xl font-black tabular-nums">{formatoPesos(turno.efectivo_deja)}</p>
          <p className="mt-1 text-sm text-slate-300">
            Retiras {formatoPesos(turno.efectivo_retirado || 0)}
          </p>
        </div>
      )}

      <Bloque>
        <Fila titulo="Cajero" valor={turno.usuario_nombre} />
        <Fila titulo="Abierto" valor={hora(turno.abierto_en)} />
        <Fila titulo="Cerrado" valor={turno.cerrado_en ? hora(turno.cerrado_en) : "—"} />
        {turno.cerrado_por && turno.cerrado_por !== turno.usuario_nombre && (
          <Fila titulo="Cerrado por" valor={turno.cerrado_por} />
        )}
      </Bloque>

      <Bloque titulo="Apertura">
        <Fila titulo="Base con que abrió" valor={formatoPesos(turno.base_efectivo)} />
        {hayDiferenciaApertura && (
          <>
            <Fila titulo="Debía haber (último cierre)" valor={formatoPesos(turno.base_esperada)} />
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-500">Al abrir</span>
              <DiferenciaCaja diferencia={turno.diferencia_apertura} />
            </div>
          </>
        )}
        {turno.nota_apertura && (
          <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
            <span className="font-semibold">Nota de apertura: </span>
            {turno.nota_apertura}
          </p>
        )}
      </Bloque>

      <Bloque titulo="Ventas">
        <Fila titulo="Facturas" valor={turno.facturas ?? 0} />
        <Fila titulo="Efectivo" valor={formatoPesos(turno.ventas_efectivo || 0)} />
        <Fila titulo="Tarjeta" valor={formatoPesos(turno.ventas_tarjeta || 0)} />
        <Fila titulo="Transferencia" valor={formatoPesos(turno.ventas_transferencia || 0)} />
        <Fila titulo="Propinas (incluidas)" valor={formatoPesos(turno.total_propinas || 0)} />
        <div className="border-t border-slate-100 pt-1.5">
          <Fila titulo="Total vendido" valor={formatoPesos(turno.total_ventas || 0)} fuerte />
        </div>
      </Bloque>

      <Bloque titulo="Efectivo">
        <Fila
          titulo={
            (turno.incluye_base ? "Esperado (base + efectivo" : "Esperado (solo efectivo vendido") +
            (Number(turno.gastos_efectivo) > 0 ? ", sin los gastos" : "") +
            (retiros > 0 ? ", sin los retiros" : "") +
            (ingresos > 0 ? ", más los ingresos" : "") +
            ")"
          }
          valor={formatoPesos(turno.efectivo_esperado || 0)}
        />
        <Fila titulo="Contado" valor={formatoPesos(turno.efectivo_contado || 0)} />
        <div className="flex items-center justify-between border-t border-slate-100 pt-2">
          <span className="text-sm font-semibold text-slate-700">Resultado</span>
          <DiferenciaCaja diferencia={turno.diferencia || 0} />
        </div>
        {hayFondo && (
          <div className="border-t border-slate-100 pt-2">
            <Fila titulo="Dejó en la caja" valor={formatoPesos(turno.efectivo_deja)} fuerte />
            <Fila titulo="Retiró" valor={formatoPesos(turno.efectivo_retirado || 0)} />
            {apartadas > 0 && (
              <p className="text-xs text-sky-800">
                De lo que dejó, {formatoPesos(apartadas)} quedaron apartados para {turno.devoluciones_apartadas_cantidad}{" "}
                {Number(turno.devoluciones_apartadas_cantidad) === 1 ? "devolución" : "devoluciones"} por entregar
                (no es base).
              </p>
            )}
          </div>
        )}
      </Bloque>

      {gastosTotal > 0 && (
        <Bloque titulo="Gastos del turno">
          <Fila titulo="En efectivo (salió de la caja)" valor={formatoPesos(turno.gastos_efectivo || 0)} />
          <Fila titulo="Con tarjeta" valor={formatoPesos(turno.gastos_tarjeta || 0)} />
          <Fila titulo="Por transferencia" valor={formatoPesos(turno.gastos_transferencia || 0)} />
          <div className="border-t border-slate-100 pt-1.5">
            <Fila
              titulo={`Total gastado (${turno.gastos_cantidad || 0})`}
              valor={formatoPesos(gastosTotal)}
              fuerte
            />
          </div>
          <p className="text-xs text-slate-400">Solo los gastos en efectivo bajan lo que debía haber en la caja.</p>
        </Bloque>
      )}

      {(retiros > 0 || ingresos > 0) && (
        <Bloque titulo="Retiros e ingresos de efectivo">
          {retiros > 0 && <Fila titulo="Retiros (salió de la caja)" valor={formatoPesos(retiros)} />}
          {ingresos > 0 && <Fila titulo="Ingresos (entró a la caja)" valor={formatoPesos(ingresos)} />}
          <p className="text-xs text-slate-400">
            Cambian lo que debía haber en la caja; no son gastos ni ventas. {Number(turno.movimientos_efectivo_cantidad || 0)}{" "}
            {Number(turno.movimientos_efectivo_cantidad || 0) === 1 ? "movimiento" : "movimientos"}.
          </p>
        </Bloque>
      )}

      {(devolucionesTotal > 0 || pendientes > 0) && (
        <Bloque titulo="Devoluciones a clientes">
          {devolucionesTotal > 0 && (
            <>
              <Fila titulo="En efectivo" valor={formatoPesos(turno.devoluciones_efectivo || 0)} />
              <Fila titulo="Por tarjeta" valor={formatoPesos(turno.devoluciones_tarjeta || 0)} />
              <Fila titulo="Por transferencia" valor={formatoPesos(turno.devoluciones_transferencia || 0)} />
              <div className="border-t border-slate-100 pt-1.5">
                <Fila titulo="Total devuelto" valor={formatoPesos(devolucionesTotal)} fuerte />
              </div>
              <p className="text-xs text-slate-400">
                Lo devuelto en efectivo ya está descontado del esperado; lo devuelto por tarjeta, del datáfono.
              </p>
            </>
          )}
          {pendientes > 0 && (
            <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
              Al cerrar quedaban {pendientes} {pendientes === 1 ? "solicitud pendiente" : "solicitudes pendientes"} de aprobación.
            </p>
          )}
        </Bloque>
      )}

      {hayComprobantes && (
        <Bloque titulo="Transferencias">
          <Fila titulo="Cobradas" valor={formatoPesos(turno.ventas_transferencia || 0)} />
          <Fila
            titulo={`Comprobantes anotados (${turno.comprobantes_cantidad || 0})`}
            valor={formatoPesos(turno.comprobantes_total || 0)}
          />
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-sm font-semibold text-slate-700">Resultado</span>
            <DiferenciaCaja
              diferencia={Number(turno.comprobantes_total) - Number(turno.ventas_transferencia || 0)}
              textos={TEXTOS_COMPROBANTES}
            />
          </div>
          {turno.comprobantes_nota && (
            <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
              <span className="font-semibold">Sin comprobantes: </span>
              {turno.comprobantes_nota}
            </p>
          )}
        </Bloque>
      )}

      {hayDatafono && (
        <Bloque titulo="Datáfono (tarjeta)">
          <Fila
            titulo={
              Number(turno.devoluciones_tarjeta) > 0
                ? "Cobrado con tarjeta, menos lo devuelto"
                : "Cobrado con tarjeta en el sistema"
            }
            valor={formatoPesos(tarjetaNeta)}
          />
          <Fila titulo="Total que dijo el datáfono" valor={formatoPesos(turno.datafono_total || 0)} />
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-sm font-semibold text-slate-700">Resultado</span>
            <DiferenciaCaja
              diferencia={Number(turno.datafono_total) - tarjetaNeta}
              textos={TEXTOS_VALOR_DATAFONO}
            />
          </div>
        </Bloque>
      )}

      {lineas.length > 0 && (
        <Bloque titulo="Efectivo contado">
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
        </Bloque>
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
