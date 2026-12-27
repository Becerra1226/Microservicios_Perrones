import { useState, useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import PanelDenominaciones from "./PanelDenominaciones";
import DiferenciaCaja from "./DiferenciaCaja";
import { conteoParaEnviar, totalConteo } from "../utils/denominaciones";
import ComprobantesTransferencia from "./ComprobantesTransferencia";
import DatafonoCierre from "./DatafonoCierre";
import PedidosAbiertosCierre from "./PedidosAbiertosCierre";
import GastosTurno from "./GastosTurno";
import MovimientosEfectivo from "./MovimientosEfectivo";
import PorEntregarCierre from "./PorEntregarCierre";
import { guardarBorrador, descartarBorrador } from "../API/turnosApi";
import { nombreDeMetodo } from "../utils/metodosPago";
import { fechaHoraCorta } from "../utils/solicitudes";
import { formatoPesos } from "../utils/formato";
import { SIN_MOVIMIENTOS } from "../utils/movimientosEfectivo";

const SIN_GASTOS = {
  cantidad: 0,
  total: 0,
  por_metodo: {
    EFECTIVO: { total: 0, cantidad: 0 },
    TARJETA: { total: 0, cantidad: 0 },
    TRANSFERENCIA: { total: 0, cantidad: 0 },
  },
  lista: [],
};
const SIN_POR_ENTREGAR = { cantidad: 0, total: 0, lista: [] };

// Lo que el cajero lleva diligenciado, en la forma en que se guarda en el servidor. Si no hay
// avance guardado (o trae basura) se usan los valores de partida.
function datosIniciales(guardado, datafonoSinVentas) {
  const g = guardado && typeof guardado === "object" ? guardado : {};
  return {
    conteo: g.conteo && typeof g.conteo === "object" ? g.conteo : {},
    incluyeBase: typeof g.incluyeBase === "boolean" ? g.incluyeBase : true,
    dejaTexto: typeof g.dejaTexto === "string" ? g.dejaTexto : null,
    notas: typeof g.notas === "string" ? g.notas : "",
    notaComprobantes: typeof g.notaComprobantes === "string" ? g.notaComprobantes : "",
    datafonoTotal:
      typeof g.datafonoTotal === "string" ? g.datafonoTotal : datafonoSinVentas ? "0" : "",
    aunNo: Array.isArray(g.aunNo) ? g.aunNo : [],
  };
}

const horaCorta = (fecha) =>
  new Date(fecha).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

const Paso = ({ numero, titulo, children }) => (
  <section className="space-y-3">
    <h4 className="flex items-center gap-2 font-bold text-slate-900">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs text-white">
        {numero}
      </span>
      {titulo}
    </h4>
    {children}
  </section>
);

// Cierre de un turno: gastos y devoluciones, contar el efectivo, decidir cuánto queda en la caja,
// cuadrar las transferencias (comprobantes) y el datáfono, revisar las cancelaciones y escribir notas.
//   turno: el turno que se cierra            ventas: el resumen de ventas de ese turno
//   comprobantes: { cantidad, total, lista }  anotados      onComprobantes(nuevos): se anotó o quitó uno
//   gastos: { cantidad, total, por_metodo, lista }          onGastos(nuevos): se anotó o quitó uno
//   movimientos: { cantidad, retiros, ingresos, neto, lista } retiros e ingresos de efectivo del turno   onMovimientos(nuevos)
//   porEntregar: { cantidad, total, lista } devoluciones aprobadas sin entregar (se apartan en la caja)
//   onRefrescar(): vuelve a pedir el cuadre (después de entregar una devolución)
//   borrador: { datos, actualizado_en } avance guardado en el servidor, o null
//   puedeAnotar: false si quien cierra no es el dueño del turno (solo ve; no anota ni guarda avance)
//   onConfirmar({ conteo, incluye_base, deja_en_caja, notas, datafono_total })
function FormularioCierre({
  turno,
  ventas,
  comprobantes,
  onComprobantes,
  gastos = SIN_GASTOS,
  onGastos,
  movimientos = SIN_MOVIMIENTOS,
  onMovimientos,
  porEntregar = SIN_POR_ENTREGAR,
  onRefrescar,
  borrador = null,
  puedeAnotar = true,
  ocupado,
  error,
  onConfirmar,
  onCancelar,
}) {
  // El avance se guarda en el servidor mientras el cajero escribe: puede salir de la pantalla,
  // atender una venta nueva y volver sin empezar de nuevo.
  const sinTarjeta = ventas.por_metodo.TARJETA.total - (ventas.devoluciones?.por_metodo?.TARJETA?.total || 0) === 0;
  const [inicial] = useState(() => datosIniciales(borrador?.datos, sinTarjeta));
  const [conteo, setConteo] = useState(inicial.conteo);
  const [incluyeBase, setIncluyeBase] = useState(inicial.incluyeBase);
  const [dejaTexto, setDejaTexto] = useState(inicial.dejaTexto); // null = todavía se usa la sugerencia
  const [notas, setNotas] = useState(inicial.notas);
  const [notaComprobantes, setNotaComprobantes] = useState(inicial.notaComprobantes);
  const [aunNo, setAunNo] = useState(inicial.aunNo); // devoluciones que el cajero dijo "Aún no"
  const [verNota, setVerNota] = useState(inicial.notas !== ""); // la nota queda escondida hasta que se pide
  const [guardadoEn, setGuardadoEn] = useState(borrador?.actualizado_en || null);
  const [falloGuardado, setFalloGuardado] = useState(false);

  // Lo devuelto a clientes en este turno baja el efectivo esperado y el total que debe marcar el datáfono
  const devuelto = (metodo) => ventas.devoluciones?.por_metodo?.[metodo]?.total || 0;
  const devueltoEfectivo = devuelto("EFECTIVO");
  const ventasEfectivo = ventas.por_metodo.EFECTIVO.total - devueltoEfectivo;
  const transferencias = ventas.por_metodo.TRANSFERENCIA;
  // Hubo transferencias (ya sin lo devuelto) y no hay ningún comprobante: se puede cerrar igual, pero hay que decir por qué
  const necesitaNotaComprobantes = transferencias.total - devuelto("TRANSFERENCIA") > 0 && comprobantes.cantidad === 0;
  const faltaNotaComprobantes = necesitaNotaComprobantes && notaComprobantes.trim().length < 3;
  const tarjeta = {
    ...ventas.por_metodo.TARJETA,
    total: ventas.por_metodo.TARJETA.total - devuelto("TARJETA"),
  };
  const pendientes = ventas.solicitudes_pendientes || 0;

  // Pedidos abiertos que impiden cerrar (null = todavía no se sabe; el servidor también lo exige)
  const [abiertos, setAbiertos] = useState(null);

  // El total del datáfono es obligatorio. Si no hubo ventas con tarjeta ya viene en 0
  // (se puede cambiar por si el datáfono marcó algo).
  const [datafonoTotal, setDatafonoTotal] = useState(inicial.datafonoTotal);

  // Gastos: solo los de efectivo salen de la caja
  const gastosEfectivo = gastos.por_metodo.EFECTIVO.total;
  const entregadas = ventas.devoluciones?.lista || [];

  // Devoluciones aprobadas sin entregar: ese dinero queda apartado en la caja
  const vigentes = porEntregar.lista.map((s) => s.id);
  const aunNoVigentes = aunNo.filter((id) => vigentes.includes(id));
  const sinResponder = puedeAnotar && porEntregar.lista.some((s) => !aunNoVigentes.includes(s.id));
  const apartado = porEntregar.total;

  const base = Number(turno.base_efectivo);
  const esperado =
    Number(ventasEfectivo) +
    (incluyeBase ? base : 0) -
    gastosEfectivo -
    movimientos.retiros.total +
    movimientos.ingresos.total;
  const contado = totalConteo(conteo);
  const diferencia = contado - esperado;

  // Sugerencia: dejar la misma base con la que se abrió, más lo apartado para devoluciones
  // (sin pasarse de lo contado)
  const deja = dejaTexto === null ? Math.min(contado, base + apartado) : Number(dejaTexto || 0);
  const dejaDeMas = deja > contado;
  const dejaPoco = apartado > 0 && !dejaDeMas && deja < apartado;
  const retira = contado - deja;

  // Sin el total del datáfono no se puede cerrar
  const falta = datafonoTotal === "";

  // ---- Guardado del avance ----
  const actual = JSON.stringify({ conteo, incluyeBase, dejaTexto, notas, notaComprobantes, datafonoTotal, aunNo });
  const ultimoGuardado = useRef(JSON.stringify(inicial));
  const ultimoVisto = useRef(actual);

  useEffect(() => {
    ultimoVisto.current = actual;
    if (!puedeAnotar || ocupado || actual === ultimoGuardado.current) return undefined;
    const espera = setTimeout(async () => {
      try {
        const guardado = await guardarBorrador(JSON.parse(actual));
        ultimoGuardado.current = actual;
        setGuardadoEn(guardado?.actualizado_en || new Date().toISOString());
        setFalloGuardado(false);
      } catch {
        setFalloGuardado(true);
      }
    }, 800);
    return () => clearTimeout(espera);
  }, [actual, puedeAnotar, ocupado]);

  // Si se sale de la pantalla antes de que corra la espera, lo último escrito se guarda igual
  useEffect(
    () => () => {
      if (puedeAnotar && ultimoVisto.current !== ultimoGuardado.current) {
        guardarBorrador(JSON.parse(ultimoVisto.current)).catch(() => {});
      }
    },
    [puedeAnotar],
  );

  const empezarDeNuevo = async () => {
    try {
      await descartarBorrador();
    } catch {
      // si no se pudo borrar en el servidor, igual se limpia la pantalla
    }
    const limpio = datosIniciales(null, sinTarjeta);
    ultimoGuardado.current = JSON.stringify(limpio);
    setConteo(limpio.conteo);
    setIncluyeBase(limpio.incluyeBase);
    setDejaTexto(limpio.dejaTexto);
    setNotas(limpio.notas);
    setNotaComprobantes(limpio.notaComprobantes);
    setVerNota(false);
    setDatafonoTotal(limpio.datafonoTotal);
    setAunNo(limpio.aunNo);
    setGuardadoEn(null);
  };

  const alternarAunNo = (id) =>
    setAunNo((anteriores) => (anteriores.includes(id) ? anteriores.filter((x) => x !== id) : [...anteriores, id]));

  const enviar = (e) => {
    e.preventDefault();
    if (dejaDeMas || falta || faltaNotaComprobantes || abiertos > 0 || sinResponder) return;
    onConfirmar({
      conteo: conteoParaEnviar(conteo),
      incluye_base: incluyeBase,
      deja_en_caja: deja,
      notas: notas.trim() || undefined,
      comprobantes_nota: necesitaNotaComprobantes ? notaComprobantes.trim() : undefined,
      datafono_total: Number(datafonoTotal),
    });
  };

  // Un Enter dentro de un campo no debe cerrar el turno por accidente: solo el botón lo cierra
  const sinEnter = (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault();
  };

  return (
    <form onSubmit={enviar} onKeyDown={sinEnter} className="space-y-6">
      {/* La clave hace que, si el servidor rechaza el cierre, la lista se consulte otra vez */}
      <PedidosAbiertosCierre key={error || "ok"} onCantidad={setAbiertos} />

      {puedeAnotar && (falloGuardado || guardadoEn) && (
        <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          {falloGuardado ? (
            <span className="font-semibold text-red-600">No se pudo guardar tu avance; revisa la conexión.</span>
          ) : (
            <span>Avance guardado a las {horaCorta(guardadoEn)}. Puedes salir y seguir después.</span>
          )}
          {guardadoEn && (
            <button
              type="button"
              onClick={empezarDeNuevo}
              disabled={ocupado}
              className="cursor-pointer font-semibold underline hover:text-slate-700 disabled:opacity-50"
            >
              Empezar de nuevo
            </button>
          )}
        </p>
      )}

      <Paso numero={1} titulo="Gastos y devoluciones">
        <GastosTurno
          gastos={gastos}
          onCambio={(nuevos) => onGastos?.(nuevos)}
          puedeAnotar={puedeAnotar}
          deshabilitado={ocupado}
          compacto
        />

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Retiros e ingresos de efectivo</p>
          <MovimientosEfectivo
            movimientos={movimientos}
            onCambio={(nuevos) => onMovimientos?.(nuevos)}
            puedeAnotar={puedeAnotar}
            deshabilitado={ocupado}
            compacto
          />
        </div>

        {entregadas.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Devoluciones entregadas en este turno
            </p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
              {entregadas.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-800">
                      {d.factura_codigo}: {d.motivo}
                    </span>
                    <span className="block text-xs text-slate-400">
                      {nombreDeMetodo(d.metodo_devolucion)} · {fechaHoraCorta(d.devuelto_en)}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums text-slate-900">{formatoPesos(d.valor)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <PorEntregarCierre
          lista={porEntregar.lista}
          aunNo={aunNoVigentes}
          onAunNo={alternarAunNo}
          onEntregada={() => onRefrescar?.()}
          puedeResponder={puedeAnotar}
          deshabilitado={ocupado}
        />
      </Paso>

      <Paso numero={2} titulo="Cuenta el efectivo de la caja">
        <PanelDenominaciones conteo={conteo} onChange={setConteo} deshabilitado={ocupado} />

        <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={incluyeBase}
            onChange={(e) => setIncluyeBase(e.target.checked)}
            disabled={ocupado}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            Mi conteo incluye la base de {formatoPesos(base)}
            <span className="block text-xs text-slate-400">
              Desmárcalo solo si ya sacaste la base y cuentas únicamente lo vendido.
            </span>
          </span>
        </label>

        <div className="space-y-2 rounded-xl border border-slate-200 p-4">
          <p className="flex justify-between text-sm">
            <span className="text-slate-500">
              Esperado ({incluyeBase ? "base + " : ""}efectivo vendido {formatoPesos(ventasEfectivo)}
              {devueltoEfectivo > 0 ? ", ya sin lo devuelto" : ""}
              {gastosEfectivo > 0 ? `${devueltoEfectivo > 0 ? " y" : ", ya sin"} los gastos` : ""}
              {movimientos.retiros.total > 0 ? ", ya sin los retiros" : ""}
              {movimientos.ingresos.total > 0 ? ", más los ingresos" : ""})
            </span>
            <span className="font-bold tabular-nums text-slate-900">{formatoPesos(esperado)}</span>
          </p>
          <p className="flex justify-between text-sm">
            <span className="text-slate-500">Contado</span>
            <span className="font-bold tabular-nums text-slate-900">{formatoPesos(contado)}</span>
          </p>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-sm font-semibold text-slate-700">Resultado</span>
            <DiferenciaCaja diferencia={diferencia} grande />
          </div>
        </div>
      </Paso>

      <Paso numero={3} titulo="¿Cuánto dinero dejas en la caja?">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            inputMode="numeric"
            value={String(deja)}
            onChange={(e) => setDejaTexto(e.target.value.replace(/\D/g, ""))}
            onFocus={(e) => e.target.select()}
            disabled={ocupado}
            aria-label="Dinero que se deja en la caja"
            className={`w-40 rounded-lg border px-3 py-2 text-lg font-bold ${
              dejaDeMas ? "border-red-400" : "border-slate-300"
            }`}
          />
          <p className="text-sm text-slate-600">
            {dejaDeMas ? (
              <span className="font-semibold text-red-600">
                No puedes dejar más de lo que contaste ({formatoPesos(contado)})
              </span>
            ) : (
              <>
                Retiras <span className="font-bold text-slate-900">{formatoPesos(retira)}</span>
              </>
            )}
          </p>
        </div>
        {apartado > 0 && (
          <p
            className={`rounded-lg p-2 text-sm ${
              dejaPoco ? "bg-amber-50 font-semibold text-amber-800" : "bg-sky-50 text-sky-900"
            }`}
          >
            De lo que dejas, <span className="font-bold">{formatoPesos(apartado)}</span> quedan apartados para devoluciones por
            entregar (no es dinero de la base).
            {dejaPoco && " Estás dejando menos de lo apartado: el siguiente turno no podrá entregarlas completas."}
          </p>
        )}

      </Paso>

      <Paso numero={4} titulo="Transferencias: anota los comprobantes">
        <ComprobantesTransferencia
          comprobantes={comprobantes}
          cobradas={transferencias}
          facturas={ventas.lista}
          onCambio={onComprobantes}
          puedeAnotar={puedeAnotar}
          deshabilitado={ocupado}
        />
        {necesitaNotaComprobantes && (
          <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <label htmlFor="nota-comprobantes" className="block text-sm font-semibold text-amber-900">
              Hubo transferencias y no anotaste ningún comprobante. ¿Por qué?
            </label>
            <input
              id="nota-comprobantes"
              type="text"
              value={notaComprobantes}
              onChange={(e) => setNotaComprobantes(e.target.value)}
              maxLength={255}
              disabled={ocupado}
              placeholder="Por ejemplo: se me olvidó anotarlos, los comprobantes no llegaron"
              aria-label="Por qué no hay comprobantes"
              className="block w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
            />
            <p className="text-xs text-amber-800">Puedes cerrar igual, pero la razón queda escrita en el cierre para quien lo revise.</p>
          </div>
        )}
      </Paso>

      <Paso numero={5} titulo="Datáfono (obligatorio)">
        {devuelto("TARJETA") > 0 && (
          <p className="text-xs text-slate-400">
            Devolviste {formatoPesos(devuelto("TARJETA"))} por tarjeta: ya está descontado de lo que debe marcar el datáfono.
          </p>
        )}
        <DatafonoCierre
          total={datafonoTotal}
          onChange={setDatafonoTotal}
          cobradas={tarjeta}
          facturas={ventas.lista}
          deshabilitado={ocupado}
        />
      </Paso>

      {verNota ? (
        <Paso numero={6} titulo="Notas (opcional)">
          <textarea
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            maxLength={255}
            rows={2}
            disabled={ocupado}
            placeholder="Por ejemplo: faltan $2.000 por un vuelto mal dado"
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </Paso>
      ) : (
        <button
          type="button"
          onClick={() => setVerNota(true)}
          className="cursor-pointer text-sm font-semibold text-slate-600 underline hover:text-slate-900"
        >
          + Agregar una nota al cierre
        </button>
      )}

      {pendientes > 0 && (
        <p className="text-xs text-slate-400">
          Quedan {pendientes} {pendientes === 1 ? "solicitud" : "solicitudes"} sin aprobar; se resuelven aparte y no frenan el cierre.
        </p>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {abiertos > 0 && (
        <p className="text-right text-sm font-semibold text-amber-600">
          Resuelve los pedidos abiertos de arriba para poder cerrar.
        </p>
      )}

      {sinResponder && (
        <p className="text-right text-sm font-semibold text-amber-600">
          Indica si ya entregaste cada devolución por entregar (paso 1).
        </p>
      )}

      {falta && (
        <p className="text-right text-sm font-semibold text-amber-600">
          Para cerrar escribe el total que dice el datáfono (paso 5).
        </p>
      )}

      {faltaNotaComprobantes && (
        <p className="text-right text-sm font-semibold text-amber-600">
          Para cerrar anota los comprobantes o escribe por qué no hay (paso 4).
        </p>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancelar}
          disabled={ocupado}
          className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={ocupado || dejaDeMas || falta || faltaNotaComprobantes || abiertos > 0 || sinResponder}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
          Cerrar turno
        </button>
      </div>
    </form>
  );
}

export default FormularioCierre;
