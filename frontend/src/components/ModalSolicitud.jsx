import { useState, useEffect } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import Modal from "./admin/Modal";
import CambioProducto from "./CambioProducto";
import { MIN_MOTIVO, MAX_MOTIVO } from "./ModalMotivo";
import { crearSolicitud } from "../API/facturacionApi";
import { obtenerOrden } from "../API/ordenesApi";
import { METODOS_PAGO } from "../utils/metodosPago";
import { formatoPesos, mensajeDe } from "../utils/formato";

const OPCIONES = [
  {
    tipo: "CAMBIO_PRODUCTO",
    titulo: "Cambiar un producto por otro",
    ayuda: "Se hace al instante, sin aprobación. Si el nuevo cuesta más cobras la diferencia; si cuesta menos, la entregas.",
  },
  {
    tipo: "ANULACION",
    titulo: "Anular la venta completa",
    ayuda: "Se devuelve todo el dinero al cliente. La venta queda anulada y no se cobra otra vez.",
  },
  {
    tipo: "DEVOLUCION_PARCIAL",
    titulo: "Devolver un producto",
    ayuda: "Se devuelve el valor de uno o varios productos; el resto de la venta sigue igual.",
  },
  {
    tipo: "CAMBIO_METODO",
    titulo: "Cambiar el método de pago",
    ayuda: "Se pagó con un método y se registró con otro. No devuelve dinero, solo corrige el cuadre.",
  },
];

// Corregir una venta ya cobrada. Cambiar un producto por otro se hace al instante; anular la venta,
// devolver un producto o corregir cómo se pagó se piden al administrador y nada cambia hasta que
// él lo aprueba.
//   factura: una fila de la lista de ventas { id, codigo, orden_id, total, pagos }
//   onHecho(mensaje): la solicitud se envió        onCerrar: cerrar la ventana
function ModalSolicitud({ factura, onHecho, onCerrar }) {
  const [tipo, setTipo] = useState("CAMBIO_PRODUCTO");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  // Devolución parcial: las líneas de la orden y cuántas unidades se devuelven de cada una
  const [lineas, setLineas] = useState(null);
  const [cantidades, setCantidades] = useState({});

  // Cambio de método: cómo se pagó de verdad
  const [pagos, setPagos] = useState(() =>
    (factura.pagos || []).map((p) => ({ metodo_pago: p.metodo_pago, valor: String(p.valor) })),
  );

  useEffect(() => {
    if (tipo !== "DEVOLUCION_PARCIAL" || lineas) return undefined;
    let activo = true;
    obtenerOrden(factura.orden_id)
      .then((orden) => activo && setLineas(orden.detalle || []))
      .catch((err) => activo && setError(mensajeDe(err)));
    return () => {
      activo = false;
    };
  }, [tipo, lineas, factura.orden_id]);

  const largo = motivo.trim().length;
  const sumaPagos = pagos.reduce((s, p) => s + Number(p.valor || 0), 0);
  const items = Object.entries(cantidades)
    .filter(([, c]) => Number(c) > 0)
    .map(([id, c]) => ({ detalle_id: Number(id), cantidad: Number(c) }));
  const valorDevuelto = (lineas || []).reduce(
    (s, l) => s + (Number(cantidades[l.id] || 0) * Number(l.subtotal)) / Number(l.cantidad),
    0,
  );

  let falta = "";
  if (largo < MIN_MOTIVO) falta = `Escribe el motivo (mínimo ${MIN_MOTIVO} letras)`;
  else if (tipo === "DEVOLUCION_PARCIAL" && items.length === 0) falta = "Elige qué producto devuelves";
  else if (tipo === "CAMBIO_METODO" && sumaPagos !== Number(factura.total)) {
    falta = `Los pagos deben sumar ${formatoPesos(factura.total)}`;
  }

  const cambiarPago = (i, campo, valor) =>
    setPagos((actuales) => actuales.map((p, j) => (j === i ? { ...p, [campo]: valor } : p)));

  const enviar = async (e) => {
    e.preventDefault();
    if (falta || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      const cuerpo = { factura_id: factura.id, tipo, motivo: motivo.trim() };
      if (tipo === "DEVOLUCION_PARCIAL") cuerpo.items = items;
      if (tipo === "CAMBIO_METODO") {
        cuerpo.pagos = pagos.map((p) => ({ metodo_pago: p.metodo_pago, valor: Number(p.valor) }));
      }
      await crearSolicitud(cuerpo);
      onHecho("Solicitud enviada: queda pendiente de aprobación del administrador.");
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };

  return (
    <Modal titulo={`Corregir ${factura.codigo}`} ocupado={ocupado} onCerrar={onCerrar} ancho="max-w-xl">
      <div className="space-y-4">
        <p className="text-sm text-slate-500">
          Venta por <b className="text-slate-800">{formatoPesos(factura.total)}</b>.{" "}
          {tipo === "CAMBIO_PRODUCTO"
            ? "El cambio de producto queda registrado en tu turno."
            : "El administrador debe aprobar la solicitud; mientras tanto la venta cuenta igual."}
        </p>

        <div className="space-y-2">
          {OPCIONES.map((o) => (
            <label
              key={o.tipo}
              className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm ${
                tipo === o.tipo ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-400"
              }`}
            >
              <input
                type="radio"
                name="tipo"
                checked={tipo === o.tipo}
                onChange={() => {
                  setTipo(o.tipo);
                  setError("");
                }}
                disabled={ocupado}
                className="mt-1"
              />
              <span>
                <span className="block font-semibold text-slate-900">{o.titulo}</span>
                <span className="block text-xs text-slate-500">{o.ayuda}</span>
              </span>
            </label>
          ))}
        </div>

        {tipo === "CAMBIO_PRODUCTO" && (
          <CambioProducto factura={factura} onHecho={onHecho} onCerrar={onCerrar} onOcupado={setOcupado} />
        )}

        {tipo !== "CAMBIO_PRODUCTO" && (
          <form onSubmit={enviar} className="space-y-4">
            {tipo === "DEVOLUCION_PARCIAL" && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">¿Qué producto devuelves?</p>
                {!lineas && !error && <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />}
                {(lineas || []).map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-semibold">{l.cantidad}×</span> {l.nombre_producto}{" "}
                      <span className="text-xs text-slate-400">{formatoPesos(l.subtotal)}</span>
                    </span>
                    <select
                      value={cantidades[l.id] || 0}
                      onChange={(e) => setCantidades((c) => ({ ...c, [l.id]: e.target.value }))}
                      disabled={ocupado}
                      aria-label={`Unidades a devolver de ${l.nombre_producto}`}
                      className="rounded-lg border border-slate-300 px-2 py-1"
                    >
                      {Array.from({ length: Number(l.cantidad) + 1 }, (_, n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                {items.length > 0 && (
                  <p className="border-t border-slate-100 pt-2 text-sm text-slate-600">
                    Se devolverían aproximadamente <b>{formatoPesos(Math.round(valorDevuelto))}</b> (el administrador confirma el valor).
                  </p>
                )}
              </div>
            )}

            {tipo === "CAMBIO_METODO" && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">¿Cómo se pagó de verdad?</p>
                {pagos.map((p, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <select
                      value={p.metodo_pago}
                      onChange={(e) => cambiarPago(i, "metodo_pago", e.target.value)}
                      disabled={ocupado}
                      className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
                    >
                      {METODOS_PAGO.map((m) => (
                        <option key={m.clave} value={m.clave}>
                          {m.nombre}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={p.valor}
                      onChange={(e) => cambiarPago(i, "valor", e.target.value.replace(/\D/g, ""))}
                      disabled={ocupado}
                      aria-label="Valor del pago"
                      className="w-32 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                    />
                    {pagos.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPagos((a) => a.filter((_, j) => j !== i))}
                        aria-label="Quitar pago"
                        className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={() => setPagos((a) => [...a, { metodo_pago: "EFECTIVO", valor: "" }])}
                    disabled={ocupado || pagos.length >= 10}
                    className="flex cursor-pointer items-center gap-1 text-slate-600 hover:text-slate-900 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" /> Agregar pago
                  </button>
                  <span className={sumaPagos === Number(factura.total) ? "font-semibold text-emerald-700" : "text-amber-700"}>
                    Suman {formatoPesos(sumaPagos)} de {formatoPesos(factura.total)}
                  </span>
                </div>
              </div>
            )}

            <label className="block text-sm font-medium text-slate-700">
              Motivo (obligatorio)
              <textarea
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                maxLength={MAX_MOTIVO}
                rows={3}
                disabled={ocupado}
                placeholder="Por ejemplo: el cliente reclamó, el producto llegó dañado"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
            )}

            <div className="flex items-center justify-end gap-2">
              {falta && <span className="mr-auto text-xs text-amber-600">{falta}</span>}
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
                disabled={Boolean(falta) || ocupado}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}
                Enviar solicitud
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

export default ModalSolicitud;
