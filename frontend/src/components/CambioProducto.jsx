import { useState, useEffect } from "react";
import { Loader2, Search } from "lucide-react";
import { MIN_MOTIVO, MAX_MOTIVO } from "./ModalMotivo";
import { cambiarProducto } from "../API/facturacionApi";
import { obtenerOrden } from "../API/ordenesApi";
import { obtenerProductos } from "../API/productosApi";
import { METODOS_PAGO } from "../utils/metodosPago";
import { estaDisponible, formatoPesos, mensajeDe } from "../utils/formato";
import { armarComanda, imprimirComanda, lugarDe } from "../utils/comanda";
import { obtenerUsuarioSesion } from "../API/http";

// Identifica este cambio: si la petición se repite (doble clic, reintento) el servidor lo registra una sola vez
const nuevaReferencia = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

// Cambiar un producto de una venta ya pagada por otro. No necesita aprobación: queda registrado con
// el motivo y el administrador lo puede revisar. Si el producto nuevo cuesta más, se cobra la
// diferencia ahora; si cuesta menos, se entrega ahora. Todo cuenta en el turno de quien lo hace.
//   factura: { id, codigo, orden_id }      lineaInicial: la línea que ya viene elegida (si se abrió desde un pedido)
//   onHecho(mensaje): el cambio quedó registrado     onCerrar: cerrar la ventana
//   onOcupado(bool): avisa a la ventana que no se puede cerrar mientras se guarda
function CambioProducto({ factura, lineaInicial, onHecho, onCerrar, onOcupado }) {
  const [referencia] = useState(nuevaReferencia);
  const [lineas, setLineas] = useState(null);
  const [pedido, setPedido] = useState(null);
  const [productos, setProductos] = useState(null);
  const [lineaId, setLineaId] = useState(null);
  const [unidades, setUnidades] = useState(1);
  const [busqueda, setBusqueda] = useState("");
  const [nuevoId, setNuevoId] = useState(null);
  const [metodo, setMetodo] = useState("EFECTIVO");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let activo = true;
    Promise.all([obtenerOrden(factura.orden_id), obtenerProductos()])
      .then(([orden, catalogo]) => {
        if (!activo) return;
        const detalle = orden.detalle || [];
        setLineas(detalle);
        setPedido({ mesa: orden.mesa ?? null, codigo: orden.codigo ?? null });
        setProductos(catalogo || []);
        if (detalle.length === 1) setLineaId(detalle[0].id);
        else if (detalle.some((l) => l.id === lineaInicial)) setLineaId(lineaInicial);
      })
      .catch((err) => activo && setError(mensajeDe(err)));
    return () => {
      activo = false;
    };
  }, [factura.orden_id, lineaInicial]);

  const linea = (lineas || []).find((l) => l.id === lineaId) || null;
  const nuevo = (productos || []).find((p) => p.id === nuevoId) || null;
  const cantidad = linea ? Math.min(unidades, Number(linea.cantidad)) : 1;
  const diferencia = linea && nuevo ? (Number(nuevo.precio) - Number(linea.precio_unitario)) * cantidad : 0;

  const texto = busqueda.trim().toLowerCase();
  const candidatos = (productos || []).filter(
    (p) => (!linea || Number(p.id) !== Number(linea.producto_id)) && (!texto || p.nombre.toLowerCase().includes(texto)),
  );

  const largo = motivo.trim().length;
  let falta = "";
  if (!linea) falta = "Elige el producto que se cambia";
  else if (!nuevo) falta = "Elige el producto nuevo";
  else if (largo < MIN_MOTIVO) falta = `Escribe el motivo (mínimo ${MIN_MOTIVO} letras)`;

  const elegirLinea = (l) => {
    setLineaId(l.id);
    setUnidades(1);
    setNuevoId(null);
    setError("");
  };

  const enviar = async (e) => {
    e.preventDefault();
    if (falta || ocupado) return;
    setOcupado(true);
    onOcupado?.(true);
    setError("");
    try {
      const respuesta = await cambiarProducto(factura.id, {
        detalle_id: linea.id,
        producto_id: nuevo.id,
        cantidad,
        motivo: motivo.trim(),
        metodo_pago: diferencia === 0 ? undefined : metodo,
        referencia,
      });
      // El producto nuevo vuelve a preparación: cocina recibe su comanda
      imprimirComanda(
        armarComanda({
          lugar: lugarDe(pedido?.mesa),
          codigo: pedido?.codigo ?? factura.codigo ?? null,
          lineas: [{ cantidad, nombre: nuevo.nombre, extras: [], sin: [] }],
          cambioPor: obtenerUsuarioSesion()?.nombre ?? null,
        }),
      );
      onHecho(respuesta.mensaje);
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
      onOcupado?.(false);
    }
  };

  const textoBoton =
    diferencia > 0
      ? `Cobrar ${formatoPesos(diferencia)} y cambiar`
      : diferencia < 0
        ? `Entregar ${formatoPesos(-diferencia)} y cambiar`
        : "Cambiar producto";

  return (
    <form onSubmit={enviar} className="space-y-4">
      {!lineas && !error && <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" />}

      {lineas && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">¿Qué producto se cambia?</p>
          {lineas.map((l) => (
            <label
              key={l.id}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${
                lineaId === l.id ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-400"
              }`}
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="linea"
                  checked={lineaId === l.id}
                  onChange={() => elegirLinea(l)}
                  disabled={ocupado}
                />
                <span>
                  <span className="font-semibold">{l.cantidad}×</span> {l.nombre_producto}
                </span>
              </span>
              <span className="text-xs text-slate-400">{formatoPesos(l.subtotal)}</span>
            </label>
          ))}
          {linea && Number(linea.cantidad) > 1 && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              Unidades que se cambian
              <select
                value={cantidad}
                onChange={(e) => setUnidades(Number(e.target.value))}
                disabled={ocupado}
                className="rounded-lg border border-slate-300 px-2 py-1"
              >
                {Array.from({ length: Number(linea.cantidad) }, (_, n) => (
                  <option key={n + 1} value={n + 1}>
                    {n + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {linea && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">¿Por cuál lo cambia?</p>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              disabled={ocupado}
              placeholder="Buscar producto"
              aria-label="Buscar producto nuevo"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-sm">
            {candidatos.length === 0 && <li className="px-3 py-3 text-center text-slate-400">No hay productos con ese nombre</li>}
            {candidatos.map((p) => {
              const agotado = !estaDisponible(p);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setNuevoId(p.id)}
                    disabled={agotado || ocupado}
                    aria-pressed={nuevoId === p.id}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left ${
                      nuevoId === p.id ? "bg-slate-900 text-white" : agotado ? "cursor-not-allowed text-slate-300" : "cursor-pointer hover:bg-slate-50"
                    }`}
                  >
                    <span>
                      {p.nombre}
                      {agotado && <span className="ml-2 text-xs">Agotado</span>}
                    </span>
                    <span className="tabular-nums">{formatoPesos(p.precio)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {linea && nuevo && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-sm text-slate-700">
            {cantidad}× {linea.nombre_producto} → {cantidad}× <b>{nuevo.nombre}</b>
          </p>
          {diferencia === 0 && <p className="text-sm font-semibold text-slate-700">Cuestan lo mismo: no hay nada que cobrar ni devolver.</p>}
          {diferencia !== 0 && (
            <>
              <p className={`text-sm font-semibold ${diferencia > 0 ? "text-amber-800" : "text-sky-800"}`}>
                {diferencia > 0
                  ? `El producto nuevo cuesta ${formatoPesos(diferencia)} más: cóbrale la diferencia al cliente.`
                  : `El producto nuevo cuesta ${formatoPesos(-diferencia)} menos: entrégale la diferencia al cliente.`}
              </p>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label={diferencia > 0 ? "Cómo se cobra" : "Cómo se entrega"}>
                {METODOS_PAGO.map((m) => (
                  <button
                    key={m.clave}
                    type="button"
                    onClick={() => setMetodo(m.clave)}
                    disabled={ocupado}
                    aria-pressed={metodo === m.clave}
                    className={`cursor-pointer rounded-lg border px-2 py-2 text-sm font-semibold ${
                      metodo === m.clave ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {m.nombre}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-400">
                {diferencia > 0
                  ? "Se suma a las ventas de tu turno."
                  : metodo === "EFECTIVO"
                    ? "Sale de tu caja: el efectivo esperado baja por este valor."
                    : metodo === "TARJETA"
                      ? "Lo que debe marcar el datáfono baja por este valor."
                      : "Queda anotado en tu turno; la caja no cambia."}
              </p>
            </>
          )}
          <p className="text-xs text-slate-400">El pedido vuelve a preparación con el producto nuevo.</p>
        </div>
      )}

      <label className="block text-sm font-medium text-slate-700">
        Motivo (obligatorio)
        <textarea
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={MAX_MOTIVO}
          rows={2}
          disabled={ocupado}
          placeholder="Por ejemplo: el cliente se equivocó al pedir"
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </label>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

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
          {textoBoton}
        </button>
      </div>
    </form>
  );
}

export default CambioProducto;
