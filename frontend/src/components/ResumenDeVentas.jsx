import { useState } from "react";
import { Receipt, Banknote, CreditCard, Smartphone, LayoutGrid } from "lucide-react";
import { METODOS_PAGO, facturasConMetodo, nombreDeMetodo } from "../utils/metodosPago";
import { formatoPesos } from "../utils/formato";
import { etiquetaDeSolicitud } from "../utils/solicitudes";
import ModalSolicitud from "./ModalSolicitud";

const ICONOS = { EFECTIVO: Banknote, TARJETA: CreditCard, TRANSFERENCIA: Smartphone };

const fechaHora = (fecha) =>
  new Date(fecha).toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function Tarjeta({ titulo, valor, destacada = false }) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        destacada ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white"
      }`}
    >
      <p className={`text-xs font-semibold uppercase tracking-wide ${destacada ? "text-slate-300" : "text-slate-400"}`}>
        {titulo}
      </p>
      <p className="mt-1 text-2xl font-black">{valor}</p>
    </div>
  );
}

// Botón-tarjeta que sirve de filtro por método de pago
function Filtro({ activo, onClick, icono: Icono, nombre, total, detalle }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 text-left transition ${
        activo
          ? "border-slate-900 bg-slate-900 text-white"
          : "border-slate-200 bg-white hover:border-slate-400"
      }`}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
          activo ? "bg-white/15 text-white" : "bg-slate-100 text-slate-600"
        }`}
      >
        <Icono className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <p className={`text-sm ${activo ? "text-slate-300" : "text-slate-500"}`}>{nombre}</p>
        <p className="text-lg font-bold">{total}</p>
        <p className={`text-xs ${activo ? "text-slate-300" : "text-slate-400"}`}>{detalle}</p>
      </div>
    </button>
  );
}

// Resumen de ventas (de un turno, de un día o de un rango): totales, total por método de pago y
// lista de facturas. Tocando un método se filtra la lista para ver solo las ventas pagadas con él;
// así se encuentra una factura mal hecha o un comprobante que falta.
//   resumen: lo que devuelve el servicio de facturación
//   verSubtotal: agrega la columna del subtotal (productos sin propina)
//   guiaDeCuadre: debajo del filtro de transferencia/tarjeta recuerda cuánto debería tener el cajero
//   puedeSolicitar: agrega el botón "Corregir" a cada venta (cambiar un producto, anular, devolver...)
//   onCambio: se llama cuando se envía una solicitud, para que la pantalla recargue sus datos
function ResumenDeVentas({ resumen, verSubtotal = false, guiaDeCuadre = false, puedeSolicitar = false, onCambio }) {
  const [metodo, setMetodo] = useState(null); // null = todas
  const [solicitando, setSolicitando] = useState(null); // la venta sobre la que se abre el formulario
  const [aviso, setAviso] = useState("");

  const devuelto = resumen.devoluciones?.total || 0;
  const pendientes = resumen.solicitudes_pendientes || 0;

  const filas = metodo ? facturasConMetodo(resumen.lista, metodo) : resumen.lista;
  const recortada = resumen.facturas > resumen.lista.length;
  const porMetodo = resumen.por_metodo;

  // El excedente que se cobró en un cambio de producto es plata de este resumen: va como una fila más
  const extras = (resumen.cambios?.lista || []).filter(
    (c) => c.valor_excedente > 0 && (!metodo || c.metodo_pago === metodo),
  );

  const sumaVisible =
    filas.reduce((suma, f) => suma + (metodo ? f.valorDelMetodo : f.total), 0) +
    extras.reduce((suma, c) => suma + c.valor_excedente, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tarjeta titulo="Facturas" valor={resumen.facturas} />
        <Tarjeta titulo={verSubtotal ? "Productos (subtotal)" : "Productos"} valor={formatoPesos(resumen.subtotal)} />
        <Tarjeta titulo="Propinas" valor={formatoPesos(resumen.propinas)} />
        <Tarjeta titulo="Total cobrado" valor={formatoPesos(resumen.total)} destacada />
      </div>

      {aviso && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{aviso}</p>
      )}

      {(devuelto > 0 || pendientes > 0) && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {devuelto > 0 && (
            <>
              Se devolvió a clientes <span className="font-bold">{formatoPesos(devuelto)}</span> en {resumen.devoluciones.cantidad}{" "}
              {resumen.devoluciones.cantidad === 1 ? "devolución" : "devoluciones"} (ya descontado del efectivo esperado).{" "}
            </>
          )}
          {pendientes > 0 && (
            <>
              Hay <span className="font-bold">{pendientes}</span>{" "}
              {pendientes === 1 ? "solicitud pendiente" : "solicitudes pendientes"} de aprobación.
            </>
          )}
        </p>
      )}

      {resumen.cambios?.cantidad > 0 && (
        <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          {resumen.cambios.cantidad === 1 ? "Hubo 1 cambio de producto" : `Hubo ${resumen.cambios.cantidad} cambios de producto`}
          {resumen.cambios.excedente > 0 && (
            <>
              : se cobró <span className="font-bold">{formatoPesos(resumen.cambios.excedente)}</span> de diferencia
            </>
          )}
          {resumen.cambios.devuelto > 0 && (
            <>
              {resumen.cambios.excedente > 0 ? " y se" : ": se"} entregó{" "}
              <span className="font-bold">{formatoPesos(resumen.cambios.devuelto)}</span>
            </>
          )}
          . Ya está incluido en los totales y en el cuadre.
        </p>
      )}

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Filtrar por método de pago
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Filtro
            activo={metodo === null}
            onClick={() => setMetodo(null)}
            icono={LayoutGrid}
            nombre="Todas las ventas"
            total={formatoPesos(resumen.total)}
            detalle={`${resumen.facturas} ${resumen.facturas === 1 ? "factura" : "facturas"}`}
          />
          {METODOS_PAGO.map(({ clave, nombre }) => {
            const datos = porMetodo[clave];
            return (
              <Filtro
                key={clave}
                activo={metodo === clave}
                onClick={() => setMetodo(metodo === clave ? null : clave)}
                icono={ICONOS[clave]}
                nombre={nombre}
                total={formatoPesos(datos.total)}
                detalle={`${datos.pagos} ${datos.pagos === 1 ? "pago" : "pagos"}`}
              />
            );
          })}
        </div>
      </div>

      {guiaDeCuadre && (metodo === "TRANSFERENCIA" || metodo === "TARJETA") && (
        <p className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          {metodo === "TRANSFERENCIA" ? (
            <>
              Para cuadrar: tus comprobantes deberían sumar{" "}
              <span className="font-bold">{formatoPesos(porMetodo.TRANSFERENCIA.total)}</span>. Si te
              falta plata, revisa en esta lista cuál venta no tiene su comprobante (o si se facturó
              por error como transferencia).
            </>
          ) : (
            <>
              Para cuadrar: el total del datáfono debería ser{" "}
              <span className="font-bold">{formatoPesos(porMetodo.TARJETA.total)}</span>. Si no
              coincide, revisa en esta lista qué venta falta o sobra.
            </>
          )}
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Factura</th>
              <th className="px-4 py-3">Fecha y hora</th>
              <th className="px-4 py-3">Pagó con</th>
              {verSubtotal && <th className="px-4 py-3 text-right">Subtotal</th>}
              <th className="px-4 py-3 text-right">Propina</th>
              <th className="px-4 py-3 text-right">Total</th>
              {puedeSolicitar && <th className="px-4 py-3 text-right">Acción</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filas.length === 0 && extras.length === 0 && (
              <tr>
                <td colSpan={(verSubtotal ? 6 : 5) + (puedeSolicitar ? 1 : 0)} className="px-4 py-10 text-center text-slate-400">
                  <Receipt className="mx-auto mb-2 h-8 w-8 opacity-30" />
                  {metodo
                    ? `No hay ventas pagadas con ${nombreDeMetodo(metodo).toLowerCase()}`
                    : "Todavía no hay facturas"}
                </td>
              </tr>
            )}
            {filas.map((f) => (
              <tr key={f.id}>
                <td className="px-4 py-3 font-semibold">
                  {f.codigo}
                  <div className="mt-1 flex flex-wrap gap-1">
                    {f.estado === "ANULADA" && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">ANULADA</span>
                    )}
                    {(f.cambios || []).length > 0 && (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">Con cambio</span>
                    )}
                    {(f.solicitudes || []).map((s) => {
                      const etiqueta = etiquetaDeSolicitud(s);
                      return (
                        etiqueta && (
                          <span key={s.id} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${etiqueta.clases}`}>
                            {etiqueta.texto}
                          </span>
                        )
                      );
                    })}
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-600">{fechaHora(f.fecha_facturacion)}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(f.pagos || []).map((p, i) => (
                      <span
                        key={i}
                        className={`rounded-full border px-2 py-0.5 text-xs ${
                          metodo === p.metodo_pago
                            ? "border-slate-900 bg-slate-900 font-semibold text-white"
                            : "border-slate-200 bg-slate-50 text-slate-600"
                        }`}
                      >
                        {nombreDeMetodo(p.metodo_pago)} {formatoPesos(p.valor)}
                      </span>
                    ))}
                  </div>
                </td>
                {verSubtotal && <td className="px-4 py-3 text-right">{formatoPesos(f.subtotal)}</td>}
                <td className="px-4 py-3 text-right">{formatoPesos(f.propina)}</td>
                <td className={`px-4 py-3 text-right font-bold ${f.estado === "ANULADA" ? "text-slate-400 line-through" : ""}`}>
                  {formatoPesos(f.total)}
                </td>
                {puedeSolicitar && (
                  <td className="px-4 py-3 text-right">
                    {f.estado !== "ANULADA" && !(f.solicitudes || []).some((s) => s.estado === "PENDIENTE") && (
                      <button
                        type="button"
                        onClick={() => setSolicitando(f)}
                        className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Corregir
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {extras.map((c) => (
              <tr key={`cambio-${c.id}`}>
                <td className="px-4 py-3 font-semibold">
                  {c.factura_codigo}
                  <div className="mt-1">
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">Cambio de producto</span>
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-600">{fechaHora(c.creado_en)}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs ${
                      metodo === c.metodo_pago
                        ? "border-slate-900 bg-slate-900 font-semibold text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600"
                    }`}
                  >
                    {nombreDeMetodo(c.metodo_pago)} {formatoPesos(c.valor_excedente)}
                  </span>
                </td>
                {verSubtotal && <td className="px-4 py-3 text-right">{formatoPesos(c.valor_excedente)}</td>}
                <td className="px-4 py-3 text-right text-slate-300">—</td>
                <td className="px-4 py-3 text-right font-bold">{formatoPesos(c.valor_excedente)}</td>
                {puedeSolicitar && <td />}
              </tr>
            ))}
          </tbody>
          {(filas.length > 0 || extras.length > 0) && (
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-bold">
              <tr>
                <td className="px-4 py-3" colSpan={verSubtotal ? 4 : 3}>
                  {metodo
                    ? `${filas.length} ${filas.length === 1 ? "factura" : "facturas"} con ${nombreDeMetodo(metodo).toLowerCase()}`
                    : `${filas.length} ${filas.length === 1 ? "factura" : "facturas"}`}
                </td>
                <td className="px-4 py-3 text-right text-slate-500" colSpan={puedeSolicitar ? 3 : 2}>
                  {metodo ? `Pagado con ${nombreDeMetodo(metodo).toLowerCase()}: ` : "Total: "}
                  <span className="text-slate-900">{formatoPesos(sumaVisible)}</span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {recortada && (
        <p className="text-xs text-slate-500">
          Se muestran las {resumen.lista.length} facturas más recientes; los totales incluyen todas.
        </p>
      )}

      {solicitando && (
        <ModalSolicitud
          factura={solicitando}
          onHecho={(mensaje) => {
            setAviso(mensaje);
            onCambio?.();
          }}
          onCerrar={() => setSolicitando(null)}
        />
      )}
    </div>
  );
}

export default ResumenDeVentas;
