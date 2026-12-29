const express = require("express");
const { randomUUID } = require("crypto");
const router = express.Router();

const facturacionModel = require("../models/facturacionModel");
const cambiosModel = require("../models/cambiosModel");
const { auditar } = require("../utils/auditoria");
const {
  METODOS_VALIDOS,
  MAX_PESOS,
  ErrorDeServicio,
  aPesos,
  formatoPesos,
  obtenerTurnoAbierto,
  cambiarProductoEnOrdenes,
} = require("../utils/servicios");

// =========================================
// Cambio de un producto por otro en una venta YA PAGADA.
//
// Lo hace el cajero al instante (sin aprobación) y queda guardado con su motivo para que el
// administrador lo revise. Todo se registra en el turno abierto de quien lo hace:
//   - si el producto nuevo cuesta MÁS, el excedente se cobra en el momento con el método que
//     se elija y suma a las ventas del turno;
//   - si cuesta MENOS, la diferencia se entrega en el momento y se descuenta del cuadre del turno;
//   - el pedido se corrige y vuelve a preparación con el producto nuevo.
// La factura original no cambia, ni tampoco los turnos ya cerrados.
// =========================================

const MIN_MOTIVO = 5;
const MAX_MOTIVO = 255;

const nombreDe = (usuario) => usuario.nombre || usuario.correo || "Usuario";
const esAdmin = (req) => req.usuario.rol === "ADMIN";
const idValido = (valor) => {
  const id = aPesos(valor);
  return id > 0 ? id : null;
};

function validarMotivo(valor) {
  const texto = typeof valor === "string" ? valor.trim() : "";
  if (texto.length < MIN_MOTIVO || texto.length > MAX_MOTIVO) {
    throw new ErrorDeServicio(
      400,
      `El motivo es obligatorio: escribe entre ${MIN_MOTIVO} y ${MAX_MOTIVO} caracteres`,
    );
  }
  return texto;
}

const leerJson = (valor) => {
  if (valor === null || valor === undefined) return null;
  return typeof valor === "string" ? JSON.parse(valor) : valor;
};

// Lo que se envía al cliente: números reales y el detalle ya leído
function darFormato(fila) {
  if (!fila) return null;
  const excedente = Number(fila.valor_excedente);
  const devuelto = Number(fila.valor_devuelto);
  return {
    id: Number(fila.id),
    referencia: fila.referencia,
    factura_id: Number(fila.factura_id),
    factura_codigo: fila.factura_codigo,
    orden_id: Number(fila.orden_id),
    turno_id: Number(fila.turno_id),
    usuario_id: Number(fila.usuario_id),
    usuario_nombre: fila.usuario_nombre,
    motivo: fila.motivo,
    detalle: leerJson(fila.detalle),
    valor_excedente: excedente,
    valor_devuelto: devuelto,
    diferencia: excedente - devuelto,
    metodo_pago: fila.metodo_pago,
    creado_en: fila.creado_en,
  };
}

function responderError(res, error, mensaje) {
  if (error instanceof ErrorDeServicio || error instanceof cambiosModel.ErrorDeCambio) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: mensaje });
}

function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

// =========================================
// POST /facturas/:id/cambio-producto
//   { detalle_id, producto_id, cantidad?, motivo, metodo_pago?, referencia? }
// cantidad: cuántas unidades se cambian (por defecto todas las de esa línea).
// metodo_pago: con qué se cobra el excedente o se entrega la diferencia (por defecto EFECTIVO);
// no se usa si el producto nuevo cuesta lo mismo.
// referencia: la genera la pantalla al abrir el cambio; si el mismo cambio llega dos veces
// (doble clic, reintento) solo se registra una.
// =========================================
router.post("/facturas/:id/cambio-producto", async (req, res) => {
  try {
    const factura_id = idValido(req.params.id);
    if (!factura_id) throw new ErrorDeServicio(400, "Id de factura inválido");

    const { detalle_id, producto_id, cantidad, motivo, metodo_pago, referencia } = req.body || {};

    const detalleId = idValido(detalle_id);
    if (!detalleId) throw new ErrorDeServicio(400, "Indica qué producto se cambia");

    const productoId = idValido(producto_id);
    if (!productoId) throw new ErrorDeServicio(400, "Indica por cuál producto se cambia");

    let unidades;
    if (cantidad !== undefined && cantidad !== null && cantidad !== "") {
      unidades = aPesos(cantidad);
      if (!(unidades >= 1)) {
        throw new ErrorDeServicio(400, "La cantidad a cambiar debe ser un número entero mayor que cero");
      }
    }

    const textoMotivo = validarMotivo(motivo);

    const metodo = metodo_pago === undefined || metodo_pago === null || metodo_pago === "" ? "EFECTIVO" : metodo_pago;
    if (!METODOS_VALIDOS.includes(metodo)) {
      throw new ErrorDeServicio(400, `Método de pago inválido: ${metodo}`);
    }

    let ref = randomUUID();
    if (referencia !== undefined && referencia !== null && referencia !== "") {
      if (typeof referencia !== "string" || !/^[A-Za-z0-9-]{8,36}$/.test(referencia)) {
        throw new ErrorDeServicio(400, "La referencia del cambio no es válida");
      }
      ref = referencia;
    }

    // El cambio queda dentro del turno de quien lo hace (y entra a su cuadre)
    const turno = await obtenerTurnoAbierto(req.headers.authorization);
    if (!turno) {
      throw new ErrorDeServicio(
        409,
        "No tienes un turno abierto. Abre tu turno para poder cambiar un producto",
      );
    }

    const factura = await facturacionModel.getFacturaById(factura_id);
    if (!factura) throw new ErrorDeServicio(404, "Factura no encontrada");
    if (!esAdmin(req) && String(factura.usuario_id) !== String(req.usuario.sub)) {
      throw new ErrorDeServicio(403, "Solo puedes cambiar productos de las ventas que cobraste tú");
    }
    if (factura.estado === "ANULADA") {
      throw new ErrorDeServicio(409, "Esta factura está anulada: no se puede cambiar un producto");
    }

    const resultado = await cambiosModel.registrar(
      {
        referencia: ref,
        factura_id,
        detalle_id: detalleId,
        turno_id: Number(turno.id),
        usuario_id: req.usuario.sub,
        usuario_nombre: nombreDe(req.usuario),
        motivo: textoMotivo,
        metodo_pago: metodo,
        maxPesos: MAX_PESOS,
      },
      {
        aplicarEnOrdenes: ({ factura: bloqueada }) =>
          cambiarProductoEnOrdenes(
            bloqueada.orden_id,
            { detalle_id: detalleId, cantidad: unidades, producto_id: productoId, referencia: ref },
            req.headers.authorization,
          ),
      },
    );

    const cambio = darFormato(await cambiosModel.getById(resultado.id));
    const estadoOrden = resultado.aplicado
      ? { estado: resultado.aplicado.estado, reabierta: Boolean(resultado.aplicado.reabierta) }
      : null;

    let mensaje = "Cambio registrado";
    if (cambio.valor_excedente > 0) {
      mensaje = `Cambio registrado: cobra ${formatoPesos(cambio.valor_excedente)} al cliente`;
    } else if (cambio.valor_devuelto > 0) {
      mensaje = `Cambio registrado: entrega ${formatoPesos(cambio.valor_devuelto)} al cliente`;
    }

    // Un reintento del mismo cambio (misma referencia) no se anota otra vez
    if (!resultado.repetido) {
      auditar(req, {
        accion: "CAMBIO_PRODUCTO",
        entidad: "factura",
        entidad_id: factura_id,
        detalle:
          `Detalle ${detalleId} por el producto ${productoId} (${unidades ? `${unidades} unidad(es)` : "todas las unidades"}). ` +
          `Cobrado de más: ${cambio.valor_excedente}. Devuelto: ${cambio.valor_devuelto}. Motivo: ${textoMotivo}`,
      });
    }

    res.status(resultado.repetido ? 200 : 201).json({
      mensaje: resultado.repetido ? "Este cambio ya estaba registrado" : mensaje,
      repetido: resultado.repetido,
      cambio,
      orden: estadoOrden,
    });
  } catch (error) {
    responderError(res, error, "Error al registrar el cambio de producto");
  }
});

// =========================================
// GET /cambios?turno_id=&factura_id=&desde=&hasta=
// El ADMIN ve todos; un cajero, solo los que hizo él.
// =========================================
router.get("/cambios", async (req, res) => {
  try {
    const { turno_id, factura_id, desde, hasta } = req.query;
    const filtro = {};

    if (turno_id !== undefined) {
      filtro.turnoId = idValido(turno_id);
      if (!filtro.turnoId) throw new ErrorDeServicio(400, "turno_id inválido");
    }
    if (factura_id !== undefined) {
      filtro.facturaId = idValido(factura_id);
      if (!filtro.facturaId) throw new ErrorDeServicio(400, "factura_id inválido");
    }
    if (desde !== undefined || hasta !== undefined) {
      const fin = hasta !== undefined ? hasta : desde;
      const inicio = desde !== undefined ? desde : hasta;
      if (!fechaValida(inicio) || !fechaValida(fin)) {
        throw new ErrorDeServicio(400, "Las fechas deben tener el formato AAAA-MM-DD");
      }
      if (inicio > fin) {
        throw new ErrorDeServicio(400, "La fecha inicial no puede ser posterior a la final");
      }
      filtro.desde = inicio;
      filtro.hasta = fin;
    }
    if (!esAdmin(req)) filtro.usuarioId = req.usuario.sub;

    const filas = await cambiosModel.listar(filtro);
    const lista = filas.map(darFormato);
    res.json({
      cantidad: lista.length,
      excedente: lista.reduce((suma, c) => suma + c.valor_excedente, 0),
      devuelto: lista.reduce((suma, c) => suma + c.valor_devuelto, 0),
      lista,
    });
  } catch (error) {
    responderError(res, error, "Error al consultar los cambios de producto");
  }
});

module.exports = router;
module.exports.darFormato = darFormato;
