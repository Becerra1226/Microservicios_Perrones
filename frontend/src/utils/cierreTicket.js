// Ticket del cierre de turno: lo que se imprime (o se guarda como PDF desde el diálogo de
// impresión) al cerrar la caja. Es un rollo de 80 mm, igual que la comanda, y lleva el
// resumen de ventas, el cuadre del efectivo, datáfono y transferencias, y los gastos (con las
// devoluciones, porque también mueven el efectivo esperado). Se arma solo con la foto del
// turno cerrado: no pide nada al servidor ni cambia nada.
import { formatoPesos } from "./formato";

function escapar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const num = (valor) => Number(valor) || 0;
const hay = (valor) => valor !== null && valor !== undefined;

function textoFecha(fecha) {
  if (!fecha) return "-";
  const f = fecha instanceof Date ? fecha : new Date(fecha);
  if (Number.isNaN(f.getTime())) return "-";
  const dos = (n) => String(n).padStart(2, "0");
  return `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}`;
}

// "Cuadra", "Sobran $x" o "Faltan $x" según el signo (diferencia = lo contado - lo esperado)
function textoResultado(diferencia, textos) {
  const d = num(diferencia);
  if (d > 0) return textos.mas(d);
  if (d < 0) return textos.menos(Math.abs(d));
  return textos.igual;
}

const TEXTOS_EFECTIVO = {
  igual: "CUADRA EXACTO",
  mas: (v) => `SOBRAN ${formatoPesos(v)}`,
  menos: (v) => `FALTAN ${formatoPesos(v)}`,
};
const TEXTOS_TRANSFERENCIAS = {
  igual: "CUADRA",
  mas: (v) => `COMPROBANTES DE MAS: ${formatoPesos(v)}`,
  menos: (v) => `FALTAN COMPROBANTES: ${formatoPesos(v)}`,
};
const TEXTOS_DATAFONO = {
  igual: "CUADRA",
  mas: (v) => `DATAFONO CON ${formatoPesos(v)} DE MAS`,
  menos: (v) => `AL DATAFONO LE FALTAN ${formatoPesos(v)}`,
};

// Las secciones del ticket como datos: [{ titulo, filas: [{ t, v, fuerte }], notas: [texto], resultado }]
// (separado del HTML para poder probarlo sin navegador).
export function seccionesDeCierre(turno, { gastos = null } = {}) {
  const t = turno || {};
  const secciones = [];

  const apertura = [{ t: "Base con que abrio", v: formatoPesos(num(t.base_efectivo)) }];
  const notasApertura = [];
  if (hay(t.diferencia_apertura)) {
    apertura.push({ t: "Debia haber", v: formatoPesos(num(t.base_esperada)) });
    notasApertura.push(`Al abrir: ${textoResultado(t.diferencia_apertura, TEXTOS_EFECTIVO)}`);
  }
  if (t.nota_apertura) notasApertura.push(`Nota: ${t.nota_apertura}`);
  secciones.push({ titulo: "Apertura", filas: apertura, notas: notasApertura });

  secciones.push({
    titulo: "Ventas",
    filas: [
      { t: "Facturas", v: String(num(t.facturas)) },
      { t: "Efectivo", v: formatoPesos(num(t.ventas_efectivo)) },
      { t: "Tarjeta", v: formatoPesos(num(t.ventas_tarjeta)) },
      { t: "Transferencia", v: formatoPesos(num(t.ventas_transferencia)) },
      { t: "Propinas (incluidas)", v: formatoPesos(num(t.total_propinas)) },
      { t: "TOTAL VENDIDO", v: formatoPesos(num(t.total_ventas)), fuerte: true },
    ],
    notas: [],
  });

  const gastosTotal = num(t.gastos_efectivo) + num(t.gastos_tarjeta) + num(t.gastos_transferencia);
  const retiros = num(t.retiros_efectivo);
  const ingresos = num(t.ingresos_efectivo);
  const devolucionesTotal =
    num(t.devoluciones_efectivo) + num(t.devoluciones_tarjeta) + num(t.devoluciones_transferencia);

  const efectivo = [
    {
      t: t.incluye_base ? "Esperado (base + efectivo)" : "Esperado (solo efectivo)",
      v: formatoPesos(num(t.efectivo_esperado)),
    },
    { t: "Contado", v: formatoPesos(num(t.efectivo_contado)) },
  ];
  const notasEfectivo = [];
  if (num(t.gastos_efectivo) > 0 || num(t.devoluciones_efectivo) > 0) {
    notasEfectivo.push("El esperado ya descuenta los gastos y devoluciones en efectivo.");
  }
  if (retiros > 0 || ingresos > 0) {
    notasEfectivo.push("El esperado ya descuenta los retiros y suma los ingresos de efectivo.");
  }
  const seccionEfectivo = {
    titulo: "Cuadre de efectivo",
    filas: efectivo,
    notas: notasEfectivo,
    resultado: textoResultado(t.diferencia, TEXTOS_EFECTIVO),
  };
  secciones.push(seccionEfectivo);

  if (hay(t.efectivo_deja)) {
    const caja = [
      { t: "Dejo en la caja", v: formatoPesos(num(t.efectivo_deja)), fuerte: true },
      { t: "Retiro", v: formatoPesos(num(t.efectivo_retirado)) },
    ];
    const notasCaja = [];
    if (num(t.devoluciones_apartadas) > 0) {
      const n = num(t.devoluciones_apartadas_cantidad);
      notasCaja.push(
        `De lo que dejo, ${formatoPesos(num(t.devoluciones_apartadas))} quedaron apartados para ${n} ${
          n === 1 ? "devolucion" : "devoluciones"
        } por entregar (no es base).`,
      );
    }
    secciones.push({ titulo: "Caja para el siguiente turno", filas: caja, notas: notasCaja });
  }

  if (hay(t.datafono_total)) {
    const tarjetaNeta = num(t.ventas_tarjeta) - num(t.devoluciones_tarjeta);
    secciones.push({
      titulo: "Datafono (tarjeta)",
      filas: [
        {
          t: num(t.devoluciones_tarjeta) > 0 ? "Sistema (menos devuelto)" : "Cobrado en el sistema",
          v: formatoPesos(tarjetaNeta),
        },
        { t: "Dijo el datafono", v: formatoPesos(num(t.datafono_total)) },
      ],
      notas: [],
      resultado: textoResultado(num(t.datafono_total) - tarjetaNeta, TEXTOS_DATAFONO),
    });
  }

  if (hay(t.comprobantes_total)) {
    secciones.push({
      titulo: "Transferencias",
      filas: [
        { t: "Cobradas", v: formatoPesos(num(t.ventas_transferencia)) },
        { t: `Comprobantes (${num(t.comprobantes_cantidad)})`, v: formatoPesos(num(t.comprobantes_total)) },
      ],
      notas: t.comprobantes_nota ? [`Sin comprobantes: ${t.comprobantes_nota}`] : [],
      resultado: textoResultado(num(t.comprobantes_total) - num(t.ventas_transferencia), TEXTOS_TRANSFERENCIAS),
    });
  }

  if (gastosTotal > 0) {
    secciones.push({
      titulo: "Gastos",
      filas: [
        { t: "En efectivo", v: formatoPesos(num(t.gastos_efectivo)) },
        { t: "Con tarjeta", v: formatoPesos(num(t.gastos_tarjeta)) },
        { t: "Por transferencia", v: formatoPesos(num(t.gastos_transferencia)) },
        { t: `TOTAL (${num(t.gastos_cantidad)})`, v: formatoPesos(gastosTotal), fuerte: true },
      ],
      notas: ["Solo los gastos en efectivo bajan lo que debia haber en la caja."],
    });

    // Por categoria: solo si la lista de gastos coincide con lo que quedo guardado en el cierre (si despues
    // se quito algun gasto, los totales ya no cuadrarian y es mejor no mostrar un desglose engañoso)
    const lista = Array.isArray(gastos) ? gastos : [];
    const sumaLista = lista.reduce((s, g) => s + num(g.valor), 0);
    if (lista.length > 0 && lista.length === num(t.gastos_cantidad) && sumaLista === gastosTotal) {
      const porCategoria = new Map();
      for (const g of lista) {
        const nombre = g.categoria || "Sin categoria";
        porCategoria.set(nombre, (porCategoria.get(nombre) || 0) + num(g.valor));
      }
      secciones.push({
        titulo: "Gastos por categoria",
        filas: [...porCategoria.entries()].map(([nombre, total]) => ({ t: nombre, v: formatoPesos(total) })),
        notas: [],
      });
    }
  }

  if (retiros > 0 || ingresos > 0) {
    const filas = [];
    if (retiros > 0) filas.push({ t: "Retiros (salio de la caja)", v: formatoPesos(retiros) });
    if (ingresos > 0) filas.push({ t: "Ingresos (entro a la caja)", v: formatoPesos(ingresos) });
    secciones.push({
      titulo: "Retiros e ingresos de efectivo",
      filas,
      notas: ["No son gastos ni ventas: solo cambian lo que debia haber en la caja."],
    });
  }

  if (devolucionesTotal > 0) {
    secciones.push({
      titulo: "Devoluciones",
      filas: [
        { t: "En efectivo", v: formatoPesos(num(t.devoluciones_efectivo)) },
        { t: "Por tarjeta", v: formatoPesos(num(t.devoluciones_tarjeta)) },
        { t: "Por transferencia", v: formatoPesos(num(t.devoluciones_transferencia)) },
        { t: "TOTAL", v: formatoPesos(devolucionesTotal), fuerte: true },
      ],
      notas: [],
    });
  }

  if (num(t.solicitudes_pendientes) > 0) {
    const n = num(t.solicitudes_pendientes);
    secciones.push({
      titulo: "Pendientes",
      filas: [],
      notas: [`Al cerrar quedaban ${n} ${n === 1 ? "solicitud pendiente" : "solicitudes pendientes"} de aprobacion.`],
    });
  }

  if (t.notas) secciones.push({ titulo: "Notas", filas: [], notas: [String(t.notas)] });

  return secciones;
}

// El documento completo del ticket (todo lo que viene de usuarios va escapado).
export function htmlCierre(turno, { negocio = "Perrones", impreso = new Date(), gastos = null } = {}) {
  const t = turno || {};
  const cuerpo = seccionesDeCierre(t, { gastos })
    .map(
      (s) =>
        `<div class="sep"></div><div class="titulo">${escapar(s.titulo)}</div>` +
        s.filas
          .map(
            (f) =>
              `<div class="fila${f.fuerte ? " fuerte" : ""}"><span>${escapar(f.t)}</span><span class="val">${escapar(f.v)}</span></div>`,
          )
          .join("") +
        (s.resultado ? `<div class="resultado">${escapar(s.resultado)}</div>` : "") +
        s.notas.map((n) => `<div class="nota">${escapar(n)}</div>`).join(""),
    )
    .join("");

  const cerradoPor =
    t.cerrado_por && t.cerrado_por !== t.usuario_nombre
      ? `<div class="fila"><span>Cerrado por</span><span class="val">${escapar(t.cerrado_por)}</span></div>`
      : "";

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Cierre de turno</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: 72mm; margin: 0 auto; padding: 3mm 0; font-family: "Courier New", monospace; font-size: 12px; color: #000; }
  .nombre { font-size: 20px; font-weight: bold; text-align: center; }
  .centro { text-align: center; font-size: 12px; }
  .sep { border-top: 1px dashed #000; margin: 2.5mm 0 1.5mm; }
  .titulo { font-weight: bold; text-transform: uppercase; margin-bottom: 1mm; }
  .fila { display: flex; justify-content: space-between; gap: 2mm; }
  .val { white-space: nowrap; text-align: right; }
  .fuerte { font-weight: bold; font-size: 13px; }
  .resultado { margin-top: 1mm; font-weight: bold; text-align: center; border: 1px solid #000; padding: 0.5mm 0; }
  .nota { font-size: 11px; margin-top: 1mm; }
</style></head><body>
<div class="nombre">${escapar(negocio)}</div>
<div class="centro">CIERRE DE TURNO</div>
<div class="sep"></div>
<div class="fila"><span>Cajero</span><span class="val">${escapar(t.usuario_nombre || "-")}</span></div>
<div class="fila"><span>Abierto</span><span class="val">${escapar(textoFecha(t.abierto_en))}</span></div>
<div class="fila"><span>Cerrado</span><span class="val">${escapar(textoFecha(t.cerrado_en))}</span></div>
${cerradoPor}
${cuerpo}
<div class="sep"></div>
<div class="centro">Impreso ${escapar(textoFecha(impreso))}</div>
</body></html>`;
}

// Imprime el cierre en una ventana oculta (no cambia la pantalla). Nunca lanza error:
// el turno ya está cerrado, imprimir es un extra. Devuelve si se pudo abrir.
export function imprimirCierre(turno, doc = document, { gastos = null } = {}) {
  try {
    const marco = doc.createElement("iframe");
    marco.setAttribute("aria-hidden", "true");
    marco.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    marco.onload = () => {
      try {
        marco.contentWindow.focus();
        marco.contentWindow.print();
      } catch {
        // sin impresora disponible no pasa nada
      }
      setTimeout(() => marco.remove(), 60000);
    };
    marco.srcdoc = htmlCierre(turno, { gastos });
    doc.body.appendChild(marco);
    return true;
  } catch {
    return false;
  }
}
