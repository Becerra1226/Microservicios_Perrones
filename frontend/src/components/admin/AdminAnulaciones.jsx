import { useState, useEffect, useCallback } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import Modal from "./Modal";
import {
  listarSolicitudes,
  aprobarSolicitud,
  rechazarSolicitud,
} from "../../API/facturacionApi";
import { obtenerCancelaciones } from "../../API/ordenesApi";
import CambiosProducto from "./CambiosProducto";
import { MIN_MOTIVO, MAX_MOTIVO } from "../ModalMotivo";
import { nombreDeMetodo } from "../../utils/metodosPago";
import { salioDeCocina, totalPerdido } from "../../utils/cancelaciones";
import { TIPOS_SOLICITUD, ESTADOS_SOLICITUD, fechaHoraCorta } from "../../utils/solicitudes";
import { formatoPesos, mensajeDe, fechaLocal } from "../../utils/formato";

const Aviso = ({ tipo = "error", children }) => (
  <div
    className={`rounded-lg border px-4 py-3 text-sm ${
      tipo === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-800"
    }`}
  >
    {children}
  </div>
);

// Lo que pidió la solicitud, en una frase corta y legible
function DetalleDeSolicitud({ s }) {
  if (s.tipo === "DEVOLUCION_PARCIAL") {
    return (
      <ul className="mt-1 text-xs text-slate-600">
        {(s.detalle?.items || []).map((it) => (
          <li key={it.detalle_id}>
            {it.cantidad}× {it.nombre} ({formatoPesos(it.valor)})
          </li>
        ))}
      </ul>
    );
  }
  if (s.tipo === "CAMBIO_METODO") {
    return (
      <p className="mt-1 text-xs text-slate-600">
        Pasaría a:{" "}
        {(s.detalle?.pagos_nuevos || []).map((p) => `${nombreDeMetodo(p.metodo_pago)} ${formatoPesos(p.valor)}`).join(" + ")}
      </p>
    );
  }
  return <p className="mt-1 text-xs text-slate-600">Se anula toda la venta de {formatoPesos(s.factura_total)}.</p>;
}

// Ventana para aprobar (con el valor a devolver y una nota opcional) o rechazar (nota obligatoria)
function ModalResolver({ solicitud, accion, onHecho, onCerrar }) {
  const aprobar = accion === "aprobar";
  const devuelveDinero = solicitud.tipo !== "CAMBIO_METODO";
  const [valor, setValor] = useState(String(solicitud.valor_maximo));
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const largo = nota.trim().length;
  const valorNumero = Number(valor || 0);
  const valorMal = aprobar && devuelveDinero && (valorNumero < 0 || valorNumero > solicitud.valor_maximo);
  const notaMal = !aprobar && (largo < MIN_MOTIVO || largo > MAX_MOTIVO);

  const enviar = async (e) => {
    e.preventDefault();
    if (valorMal || notaMal || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      if (aprobar) {
        await aprobarSolicitud(solicitud.id, {
          valor_devolver: devuelveDinero ? valorNumero : undefined,
          nota: nota.trim() || undefined,
        });
        onHecho(`Solicitud de ${solicitud.factura_codigo} aprobada.`);
      } else {
        await rechazarSolicitud(solicitud.id, nota.trim());
        onHecho(`Solicitud de ${solicitud.factura_codigo} rechazada.`);
      }
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <Modal
      titulo={`${aprobar ? "Aprobar" : "Rechazar"} · ${TIPOS_SOLICITUD[solicitud.tipo]}`}
      ocupado={ocupado}
      onCerrar={onCerrar}
      ancho="max-w-md"
    >
      <form onSubmit={enviar} className="space-y-4">
        <p className="text-sm text-slate-600">
          {solicitud.factura_codigo} · pedida por <b>{solicitud.solicitado_por_nombre}</b>: “{solicitud.motivo}”
        </p>

        {aprobar && devuelveDinero && (
          <label className="block text-sm font-medium text-slate-700">
            Valor a devolver al cliente (máximo {formatoPesos(solicitud.valor_maximo)})
            <input
              type="text"
              inputMode="numeric"
              value={valor}
              onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
              disabled={ocupado}
              className={`mt-1 block w-full rounded-lg border px-3 py-2 text-lg font-bold ${valorMal ? "border-red-400" : "border-slate-300"}`}
            />
            {valorMal && <span className="mt-1 block text-xs font-normal text-red-600">No puede superar el máximo.</span>}
          </label>
        )}

        {aprobar && !devuelveDinero && (
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            Un cambio de método no devuelve dinero. Si la venta es de un turno que sigue abierto, el cuadre se corrige;
            si el turno ya cerró, queda solo como nota aprobada.
          </p>
        )}

        <label className="block text-sm font-medium text-slate-700">
          {aprobar ? "Nota (opcional)" : "¿Por qué se rechaza? (obligatorio)"}
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={MAX_MOTIVO}
            rows={3}
            disabled={ocupado}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>

        {error && <Aviso>{error}</Aviso>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            disabled={ocupado}
            className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Volver
          </button>
          <button
            type="submit"
            disabled={valorMal || notaMal || ocupado}
            className={`flex cursor-pointer items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60 ${
              aprobar ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
            {aprobar ? "Aprobar" : "Rechazar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Solicitudes del cajero (pendientes o ya resueltas)
function Solicitudes({ estado }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [resolviendo, setResolviendo] = useState(null); // { solicitud, accion }

  const cargar = useCallback(async () => {
    try {
      const filas = await listarSolicitudes(estado ? { estado } : {});
      setLista([...filas].sort((a, b) => b.id - a.id));
      setError("");
    } catch (err) {
      setError(mensajeDe(err));
    }
  }, [estado]);

  useEffect(() => {
    const carga = setTimeout(cargar, 0);
    return () => clearTimeout(carga);
  }, [cargar]);

  return (
    <div className="space-y-4">
      {error && <Aviso>{error}</Aviso>}
      {aviso && <Aviso tipo="ok">{aviso}</Aviso>}

      {!lista && !error && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {lista && lista.length === 0 && (
        <p className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          {estado === "PENDIENTE" ? "No hay solicitudes por aprobar." : "Todavía no hay solicitudes."}
        </p>
      )}

      {(lista || []).map((s) => {
        const e = ESTADOS_SOLICITUD[s.estado];
        return (
          <div key={s.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-slate-900">
                  {s.factura_codigo} · {TIPOS_SOLICITUD[s.tipo]}{" "}
                  <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${e.clases}`}>{e.texto}</span>
                </p>
                <p className="text-xs text-slate-400">
                  {s.solicitado_por_nombre} · {fechaHoraCorta(s.creada_en)} · venta de {formatoPesos(s.factura_total)}
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  <span className="font-semibold">Motivo:</span> “{s.motivo}”
                </p>
                <DetalleDeSolicitud s={s} />
                {s.estado !== "PENDIENTE" && (
                  <p className="mt-2 text-xs text-slate-500">
                    {s.estado === "APROBADA" ? "Aprobada" : "Rechazada"} por {s.resuelta_por_nombre} el{" "}
                    {fechaHoraCorta(s.resuelta_en)}
                    {s.nota_admin ? ` · “${s.nota_admin}”` : ""}
                  </p>
                )}
                {s.estado === "APROBADA" && s.requiere_devolucion && (
                  <p className={`mt-1 text-xs font-semibold ${s.devuelto ? "text-emerald-700" : "text-sky-700"}`}>
                    {formatoPesos(s.valor_devolver)}{" "}
                    {s.devuelto
                      ? `devueltos en ${nombreDeMetodo(s.metodo_devolucion).toLowerCase()} por ${s.devuelto_por_nombre}`
                      : "por devolver: el cajero aún no confirma la entrega"}
                  </p>
                )}
              </div>

              {s.estado === "PENDIENTE" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setResolviendo({ solicitud: s, accion: "aprobar" })}
                    className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    Aprobar
                  </button>
                  <button
                    type="button"
                    onClick={() => setResolviendo({ solicitud: s, accion: "rechazar" })}
                    className="cursor-pointer rounded-lg border border-red-300 px-4 py-2 text-sm font-bold text-red-600 hover:bg-red-50"
                  >
                    Rechazar
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}

      {resolviendo && (
        <ModalResolver
          solicitud={resolviendo.solicitud}
          accion={resolviendo.accion}
          onHecho={(mensaje) => {
            setAviso(mensaje);
            cargar();
          }}
          onCerrar={() => setResolviendo(null)}
        />
      )}
    </div>
  );
}

// Cancelaciones de pedidos y de productos, cada una con su motivo, quién la hizo y cuánto valía
function Cancelaciones() {
  const [desde, setDesde] = useState(() => fechaLocal(29));
  const [hasta, setHasta] = useState(() => fechaLocal());
  const [tipo, setTipo] = useState("");
  const [lista, setLista] = useState(null);
  const [error, setError] = useState("");

  const consultar = useCallback(async (d, h, t) => {
    setLista(null);
    try {
      setLista(await obtenerCancelaciones({ desde: d, hasta: h, ...(t ? { tipo: t } : {}) }));
      setError("");
    } catch (err) {
      setError(mensajeDe(err));
    }
  }, []);

  useEffect(() => {
    const carga = setTimeout(() => consultar(fechaLocal(29), fechaLocal(), ""), 0);
    return () => clearTimeout(carga);
  }, [consultar]);

  // Solo lo que ya había salido de la cocina es una pérdida
  const total = totalPerdido(lista || []);

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          consultar(desde, hasta, tipo);
        }}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
      >
        <label className="block text-sm font-medium text-slate-700">
          Desde
          <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} required className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Hasta
          <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} required className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Qué se canceló
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="">Todo</option>
            <option value="PRODUCTO">Productos</option>
            <option value="ORDEN">Pedidos completos</option>
          </select>
        </label>
        <button type="submit" className="cursor-pointer rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700">
          Consultar
        </button>
      </form>

      {error && <Aviso>{error}</Aviso>}
      {!lista && !error && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {lista && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Pedido</th>
                <th className="px-4 py-3">Qué se canceló</th>
                <th className="px-4 py-3">Motivo</th>
                <th className="px-4 py-3">Quién</th>
                <th className="px-4 py-3 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lista.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    No hubo cancelaciones en ese rango.
                  </td>
                </tr>
              )}
              {lista.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap text-slate-600">{fechaHoraCorta(c.creada_en)}</td>
                  <td className="px-4 py-3 font-semibold">
                    {c.codigo}
                    {c.mesa && <span className="block text-xs font-normal text-slate-400">Mesa {c.mesa}</span>}
                  </td>
                  <td className="px-4 py-3">
                    {c.tipo === "PRODUCTO" ? (
                      <>
                        {c.cantidad}× {c.nombre_producto}
                        <span className="block text-xs text-slate-400">
                          {salioDeCocina(c) ? "ya había salido" : "no alcanzó a salir"}
                        </span>
                      </>
                    ) : (
                      "Pedido completo"
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">“{c.motivo}”</td>
                  <td className="px-4 py-3">{c.usuario_nombre}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {salioDeCocina(c) ? formatoPesos(c.valor) : <span className="text-slate-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            {lista.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-bold">
                <tr>
                  <td className="px-4 py-3" colSpan={5}>
                    {lista.length} {lista.length === 1 ? "cancelación" : "cancelaciones"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="block text-xs font-normal text-slate-500">Perdido</span>
                    {formatoPesos(total)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <p className="text-xs text-slate-400">
        Aquí aparecen las cancelaciones de pedidos y de productos que no estaban cobrados. Solo cuenta como pérdida lo que
        ya había salido de la cocina. Los productos ya cobrados pasan por solicitud (pestañas de arriba).
      </p>
    </div>
  );
}

const PESTANAS = [
  { clave: "pendientes", texto: "Por aprobar" },
  { clave: "historial", texto: "Historial" },
  { clave: "cancelaciones", texto: "Cancelaciones y motivos" },
  { clave: "cambios", texto: "Cambios de producto" },
];

// Panel del administrador: aprobar o rechazar lo que piden los cajeros y revisar por qué se cancela
function AdminAnulaciones() {
  const [pestana, setPestana] = useState("pendientes");
  const [version, setVersion] = useState(0); // para "Actualizar": se vuelve a montar la pestaña

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
        <button
          type="button"
          onClick={() => setVersion((v) => v + 1)}
          className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Actualizar
        </button>
      </div>

      {pestana === "pendientes" && <Solicitudes key={`p${version}`} estado="PENDIENTE" />}
      {pestana === "historial" && <Solicitudes key={`h${version}`} estado="" />}
      {pestana === "cancelaciones" && <Cancelaciones key={`c${version}`} />}
      {pestana === "cambios" && <CambiosProducto key={`x${version}`} />}
    </div>
  );
}

export default AdminAnulaciones;
