// Comanda: el ticket que se imprime para la cocina.
//
// Se arma en el navegador y se imprime en un papel angosto (rollo de 80 mm). Lleva el
// lugar (mesa o venta sin número), la hora, quién tomó el pedido y los productos por
// tanda. Debajo de cada producto van sus extras ("+ Tocineta") y lo que el cliente no
// quiere ("- Sin cebolla"). No cambia nada en el servidor ni en el estado del pedido.

// Las líneas del carrito: cada producto con sus extras agrupados ("2× Queso extra")
// y lo que se quita ("Sin cebolla").
export function lineasDeCarrito(carrito) {
  return (carrito || []).map((item) => {
    const porExtra = new Map();
    (item.extras || []).forEach((extra) => {
      const clave = extra.id ?? extra.nombre;
      const actual = porExtra.get(clave) || { nombre: extra.nombre, veces: 0 };
      actual.veces += 1;
      porExtra.set(clave, actual);
    });
    return {
      cantidad: Number(item.cantidad) || 1,
      nombre: item.nombre,
      extras: [...porExtra.values()].map((e) =>
        e.veces > 1 ? `${e.veces}× ${e.nombre}` : e.nombre,
      ),
      sin: [...(item.sin || [])],
    };
  });
}

// Las líneas de una orden ya guardada (las que devuelve el servidor, con sus notas en `sin`).
// Los pedidos anteriores a esa mejora tenían las notas solo en el navegador ({ nombre, sin }):
// si el servidor no trae notas, se pegan al producto que tiene ese nombre.
export function lineasDeDetalle(detalle, notas = []) {
  return (detalle || []).map((linea) => {
    const delServidor = Array.isArray(linea.sin) ? linea.sin : [];
    const nota = (notas || []).find((n) => n.nombre === linea.nombre_producto);
    return {
      cantidad: Number(linea.cantidad) || 1,
      nombre: linea.nombre_producto,
      extras: [],
      sin: delServidor.length > 0 ? [...delServidor] : nota ? [...nota.sin] : [],
    };
  });
}

// El texto del lugar: "Mesa 4" o "Venta sin número".
export function lugarDe(mesa) {
  return mesa === null || mesa === undefined || mesa === "" ? "Venta sin número" : `Mesa ${mesa}`;
}

// Junta los datos de una comanda. `hora` por defecto es ahora.
// tomo: quién tomó el pedido. cambioPor: quién hizo el cambio de producto.
export function armarComanda({
  lugar,
  codigo = null,
  tanda = null,
  lineas,
  tomo = null,
  cambioPor = null,
  reimpresion = false,
  hora = new Date(),
}) {
  return { lugar, codigo, tanda, lineas, tomo, cambioPor, reimpresion, hora };
}

function escapar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// "Sin cebolla" se imprime tal cual; si la nota viene sin ese "Sin" se lo ponemos.
function textoSin(nota) {
  const texto = String(nota ?? "").trim();
  return /^sin\b/i.test(texto) ? texto : `Sin ${texto}`;
}

function textoHora(fecha) {
  const f = fecha instanceof Date ? fecha : new Date(fecha);
  const dos = (n) => String(n).padStart(2, "0");
  return `${dos(f.getDate())}/${dos(f.getMonth() + 1)} ${dos(f.getHours())}:${dos(f.getMinutes())}`;
}

// El documento completo del ticket (todo lo que viene de usuarios va escapado).
export function htmlComanda(comanda) {
  const lineas = comanda.lineas
    .map(
      (l) =>
        `<div class="linea"><span class="cant">${escapar(l.cantidad)}x</span> ${escapar(l.nombre)}</div>` +
        (l.extras || []).map((e) => `<div class="extra">+ ${escapar(e)}</div>`).join("") +
        (l.sin || []).map((s) => `<div class="sin">- ${escapar(textoSin(s))}</div>`).join(""),
    )
    .join("");

  const quien = comanda.cambioPor
    ? `Cambio por: ${comanda.cambioPor}`
    : comanda.tomo
      ? `Tomó: ${comanda.tomo}`
      : "";

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Comanda</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: 72mm; margin: 0 auto; padding: 3mm 0; font-family: "Courier New", monospace; font-size: 14px; color: #000; }
  .lugar { font-size: 26px; font-weight: bold; text-align: center; }
  .centro { text-align: center; font-size: 12px; }
  .reimp { text-align: center; font-weight: bold; font-size: 12px; border: 1px solid #000; margin: 2mm 0; }
  .sep { border-top: 1px dashed #000; margin: 2mm 0; }
  .linea { font-size: 17px; font-weight: bold; margin-top: 1.5mm; }
  .cant { display: inline-block; min-width: 9mm; }
  .extra { font-size: 13px; padding-left: 9mm; }
  .sin { font-size: 14px; font-weight: bold; padding-left: 9mm; }
</style></head><body>
<div class="lugar">${escapar(comanda.lugar)}</div>
${comanda.codigo ? `<div class="centro">${escapar(comanda.codigo)}</div>` : ""}
<div class="centro">${comanda.tanda ? `Tanda ${escapar(comanda.tanda)} - ` : ""}${escapar(textoHora(comanda.hora))}</div>
${quien ? `<div class="centro">${escapar(quien)}</div>` : ""}
${comanda.reimpresion ? '<div class="reimp">REIMPRESION</div>' : ""}
<div class="sep"></div>
${lineas}
<div class="sep"></div>
</body></html>`;
}

// Imprime la comanda en una ventana oculta (no cambia la pantalla de la caja).
// Nunca lanza error: el pedido ya está guardado, imprimir es un extra. Devuelve si se pudo abrir.
export function imprimirComanda(comanda, doc = document) {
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
    marco.srcdoc = htmlComanda(comanda);
    doc.body.appendChild(marco);
    return true;
  } catch {
    return false;
  }
}
