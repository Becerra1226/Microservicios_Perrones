const mysql = require("mysql2/promise");
const { randomUUID } = require("crypto");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// La mesa ya tiene una orden abierta (lo detecta el índice único mesa_activa)
class MesaOcupadaError extends Error {}

// Se quiso quitar una mesa que todavía tiene un pedido abierto
class MesasOcupadasError extends Error {
  constructor(numeros) {
    super("Hay mesas ocupadas");
    this.numeros = numeros;
  }
}

// No se pueden agregar productos a la orden; el motivo dice por qué
class OrdenNoModificableError extends Error {
  constructor(motivo) {
    super(motivo);
    this.motivo = motivo; // NO_ENCONTRADA | CANCELADA | PAGADA
  }
}

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// =========================================
// Obtener órdenes (con filtros opcionales)
// =========================================
// estados: lista de estados (PENDIENTE, LISTA...); estado_pago y mesa: valor único
async function getOrdenes({ estados, estado_pago, mesa } = {}) {
  const condiciones = [];
  const valores = [];

  if (estados && estados.length > 0) {
    condiciones.push(`estado IN (${estados.map(() => "?").join(",")})`);
    valores.push(...estados);
  }
  if (estado_pago) {
    condiciones.push("estado_pago = ?");
    valores.push(estado_pago);
  }
  if (mesa) {
    condiciones.push("mesa = ?");
    valores.push(mesa);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";

  const result = await conection.query(
    `
        SELECT * FROM ordenes
        ${where}
        ORDER BY fecha_creacion DESC
    `,
    valores,
  );

  return result[0];
}

// =========================================
// Obtener orden por ID
// =========================================
async function getOrdenById(id) {
  const result = await conection.query(
    `
        SELECT * FROM ordenes
        WHERE id = ?
    `,
    [id],
  );

  return result[0];
}

// =========================================
// Mesas: cada mesa con su orden abierta (si tiene)
// =========================================
// La orden abierta de una mesa es la que tiene mesa_activa = número de mesa;
// el índice único garantiza que hay una sola.
const SELECT_MESAS = `
        SELECT m.numero, m.nombre, m.activa,
               o.id AS orden_id, o.codigo, o.estado, o.estado_pago,
               o.paga_al_final, o.subtotal, o.total, o.fecha_creacion, o.tomado_por_nombre,
               (SELECT MAX(d.ronda) FROM detalle_orden d WHERE d.orden_id = o.id) AS rondas
        FROM mesas m
        LEFT JOIN ordenes o ON o.mesa_activa = m.numero
`;

// todas = true incluye las mesas desactivadas (lo usa el panel de administración)
async function getMesas({ todas = false } = {}) {
  const result = await conection.query(
    `${SELECT_MESAS} ${todas ? "" : "WHERE m.activa = 1"} ORDER BY m.numero`,
  );

  return result[0];
}

// Deja activas las mesas 1..cantidad (crea las que falten) y desactiva las demás.
// Las mesas que se van a quitar no pueden tener un pedido abierto.
async function fijarCantidadMesas(cantidad) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ocupadas] = await conexion.query(
      `SELECT mesa_activa AS numero FROM ordenes
       WHERE mesa_activa IS NOT NULL AND mesa_activa > ?
       ORDER BY mesa_activa`,
      [cantidad],
    );

    if (ocupadas.length > 0) {
      throw new MesasOcupadasError(ocupadas.map((fila) => Number(fila.numero)));
    }

    const filas = [];
    for (let numero = 1; numero <= cantidad; numero++) {
      filas.push([numero, `Mesa ${numero}`]);
    }

    await conexion.query(
      "INSERT INTO mesas (numero, nombre) VALUES ? ON DUPLICATE KEY UPDATE activa = 1",
      [filas],
    );
    await conexion.query("UPDATE mesas SET activa = 0 WHERE numero > ?", [
      cantidad,
    ]);

    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function getMesa(numero) {
  const result = await conection.query(`${SELECT_MESAS} WHERE m.numero = ?`, [
    numero,
  ]);

  return result[0][0] || null;
}

// =========================================
// Crear orden con su detalle (todo o nada)
// =========================================
// La orden y todas sus líneas se guardan en una sola transacción:
// si algo falla, no queda ninguna orden a medias.
// mesa: número de mesa (o null); pagaAlFinal: cuenta abierta que se paga al final.
async function createOrdenConDetalle(
  subtotal,
  total,
  detalles,
  { mesa = null, pagaAlFinal = false, tomadoPor = null, tomadoPorNombre = null } = {},
) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    // El código definitivo se basa en el id; mientras tanto se usa uno temporal único
    let orden;
    try {
      [orden] = await conexion.query(
        `
        INSERT INTO ordenes (codigo, subtotal, total, estado, estado_pago, mesa, paga_al_final, tomado_por, tomado_por_nombre)
        VALUES (?, ?, ?, 'PENDIENTE', 'PENDIENTE', ?, ?, ?, ?)
      `,
        [`TMP-${randomUUID()}`, subtotal, total, mesa, pagaAlFinal ? 1 : 0, tomadoPor, tomadoPorNombre],
      );
    } catch (error) {
      // El código temporal es único, así que un duplicado solo puede ser la mesa
      if (esDuplicado(error) && mesa !== null) throw new MesaOcupadaError();
      throw error;
    }

    const orden_id = orden.insertId;
    const codigo = `ORD-${String(orden_id).padStart(6, "0")}`;

    await conexion.query(`UPDATE ordenes SET codigo = ? WHERE id = ?`, [
      codigo,
      orden_id,
    ]);

    const filas = detalles.map((d) => [
      orden_id,
      d.producto_id,
      d.nombre_producto,
      d.precio_unitario,
      d.cantidad,
      d.subtotal,
      1,
      tomadoPorNombre,
      d.sin && d.sin.length > 0 ? JSON.stringify(d.sin) : null,
    ]);

    await conexion.query(
      `
        INSERT INTO detalle_orden (
            orden_id,
            producto_id,
            nombre_producto,
            precio_unitario,
            cantidad,
            subtotal,
            ronda,
            tomado_por_nombre,
            sin
        )
        VALUES ?
      `,
      [filas],
    );

    await conexion.commit();

    return { orden_id, codigo };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

// =========================================
// Agregar productos a una orden abierta (una tanda nueva)
// =========================================
// Bloquea la fila de la orden mientras trabaja: así dos cajeros que agregan al mismo
// tiempo quedan en fila, y un cobro simultáneo (que también necesita esa fila) espera
// a que termine. Solo se puede agregar si la orden no está pagada ni cancelada.
// Si estaba LISTA o ENTREGADA vuelve a PENDIENTE: cocina tiene algo nuevo que preparar.
async function agregarProductos(orden_id, detalles, tomadoPorNombre = null) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ordenes] = await conexion.query(
      "SELECT id, estado, estado_pago FROM ordenes WHERE id = ? FOR UPDATE",
      [orden_id],
    );

    if (ordenes.length === 0) throw new OrdenNoModificableError("NO_ENCONTRADA");
    if (ordenes[0].estado === "CANCELADA")
      throw new OrdenNoModificableError("CANCELADA");
    if (ordenes[0].estado_pago === "PAGADA")
      throw new OrdenNoModificableError("PAGADA");

    const [maxima] = await conexion.query(
      "SELECT COALESCE(MAX(ronda), 0) AS ronda FROM detalle_orden WHERE orden_id = ?",
      [orden_id],
    );
    const ronda = Number(maxima[0].ronda) + 1;

    const filas = detalles.map((d) => [
      orden_id,
      d.producto_id,
      d.nombre_producto,
      d.precio_unitario,
      d.cantidad,
      d.subtotal,
      ronda,
      tomadoPorNombre,
      d.sin && d.sin.length > 0 ? JSON.stringify(d.sin) : null,
    ]);

    await conexion.query(
      `
        INSERT INTO detalle_orden (
            orden_id,
            producto_id,
            nombre_producto,
            precio_unitario,
            cantidad,
            subtotal,
            ronda,
            tomado_por_nombre,
            sin
        )
        VALUES ?
      `,
      [filas],
    );

    // Los totales se recalculan siempre desde las líneas: nunca se desfasan
    await conexion.query(
      `
        UPDATE ordenes
        SET subtotal = (SELECT SUM(subtotal) FROM detalle_orden WHERE orden_id = ?),
            total = (SELECT SUM(subtotal) FROM detalle_orden WHERE orden_id = ?),
            estado = CASE WHEN estado IN ('LISTA', 'ENTREGADA') THEN 'PENDIENTE' ELSE estado END
        WHERE id = ?
      `,
      [orden_id, orden_id, orden_id],
    );

    const [actual] = await conexion.query(
      "SELECT subtotal, total, estado FROM ordenes WHERE id = ?",
      [orden_id],
    );

    await conexion.commit();

    return {
      ronda,
      subtotal: Number(actual[0].subtotal),
      total: Number(actual[0].total),
      estado: actual[0].estado,
    };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

// =========================================
// Obtener detalle de una orden
// =========================================
// Lo que el cliente no quiere en un producto se guarda como texto JSON; aquí vuelve a ser una lista
function leerSin(valor) {
  if (!valor) return [];
  try {
    const lista = typeof valor === "string" ? JSON.parse(valor) : valor;
    return Array.isArray(lista) ? lista.map(String) : [];
  } catch {
    return [];
  }
}

async function getDetalleOrden(orden_id) {
  const result = await conection.query(
    `
        SELECT * FROM detalle_orden
        WHERE orden_id = ?
        ORDER BY ronda, id
    `,
    [orden_id],
  );

  return result[0].map((fila) => ({ ...fila, sin: leerSin(fila.sin) }));
}

// =========================================
// Cambiar el estado de servicio de una orden
// =========================================
// El UPDATE es condicional: solo cambia si la orden sigue en el estado "desde"
// (y, si se pide, con el estado de pago esperado). Devuelve cuántas filas cambió:
// 0 significa que alguien más la modificó antes.
async function cambiarEstado(id, desde, hasta, estadoPago) {
  let sql = "UPDATE ordenes SET estado = ? WHERE id = ? AND estado = ?";
  const valores = [hasta, id, desde];

  if (estadoPago) {
    sql += " AND estado_pago = ?";
    valores.push(estadoPago);
  }

  const result = await conection.query(sql, valores);

  return result[0].affectedRows;
}

// =========================================
// Marcar una orden como pagada (solo si estaba pendiente y no está cancelada)
// =========================================
// Si se indica subtotalEsperado, solo se marca si el subtotal sigue siendo ese: así,
// si alguien agregó productos mientras se cobraba, el cobro se rechaza en vez de dejar
// productos sin cobrar.
async function marcarPagada(id, subtotalEsperado) {
  let sql = `
        UPDATE ordenes
        SET estado_pago = 'PAGADA'
        WHERE id = ? AND estado_pago = 'PENDIENTE' AND estado <> 'CANCELADA'`;
  const valores = [id];

  if (subtotalEsperado !== undefined && subtotalEsperado !== null) {
    sql += " AND subtotal = ?";
    valores.push(subtotalEsperado);
  }

  const result = await conection.query(sql, valores);

  return result[0].affectedRows;
}

// =========================================
// Revertir el pago
// =========================================
// Lo usa facturación para deshacer su cambio si no puede confirmar la factura.
// Solo si la orden no se ha entregado (o si es una cuenta abierta, que se entrega antes de pagar).
async function revertirPago(id) {
  const result = await conection.query(
    `
        UPDATE ordenes
        SET estado_pago = 'PENDIENTE'
        WHERE id = ? AND estado_pago = 'PAGADA' AND estado <> 'CANCELADA'
          AND (paga_al_final = 1 OR estado IN ('PENDIENTE', 'LISTA'))
    `,
    [id],
  );

  return result[0].affectedRows;
}

// =========================================
// Anular una orden ya pagada
// =========================================
// Lo usa facturación cuando el admin aprueba anular una venta. La orden queda CANCELADA
// (con eso se libera la mesa) pero conserva estado_pago = PAGADA: así se distingue de una
// orden cancelada antes de cobrarse (esa quedó PENDIENTE) y nadie vuelve a cobrarla.
async function anularPagada(id) {
  const result = await conection.query(
    `
        UPDATE ordenes
        SET estado = 'CANCELADA'
        WHERE id = ? AND estado_pago = 'PAGADA' AND estado <> 'CANCELADA'
    `,
    [id],
  );

  return result[0].affectedRows;
}

// =========================================
// Cancelaciones (siempre con motivo)
// =========================================
// Error con un código HTTP asociado, para que el controlador responda claro
class CancelacionError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

// Pedidos abiertos: los que todavía hay que preparar, entregar o cobrar. Un pedido deja de estar
// abierto al cancelarse o al quedar ENTREGADO y PAGADO. Con esto se decide si se puede cerrar un turno.
async function getAbiertas() {
  const [filas] = await conection.query(
    `
        SELECT o.id, o.codigo, o.mesa, m.nombre AS mesa_nombre, o.estado, o.estado_pago,
               o.paga_al_final, o.subtotal, o.fecha_creacion
        FROM ordenes o
        LEFT JOIN mesas m ON m.numero = o.mesa
        WHERE o.estado <> 'CANCELADA'
          AND NOT (o.estado = 'ENTREGADA' AND o.estado_pago = 'PAGADA')
        ORDER BY o.fecha_creacion, o.id
    `,
  );

  return filas;
}

// Cancela un pedido completo que no está pagado y guarda el motivo, todo en una transacción.
// Devuelve 0 si el pedido cambió mientras tanto (ya no estaba en el estado "desde" o ya se pagó).
async function cancelarOrden(id, { desde, motivo, usuario_id, usuario_nombre }) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ordenes] = await conexion.query(
      "SELECT subtotal FROM ordenes WHERE id = ? FOR UPDATE",
      [id],
    );
    if (ordenes.length === 0) {
      await conexion.rollback();
      return 0;
    }

    const [r] = await conexion.query(
      `UPDATE ordenes SET estado = 'CANCELADA'
       WHERE id = ? AND estado = ? AND estado_pago = 'PENDIENTE'`,
      [id, desde],
    );
    if (r.affectedRows !== 1) {
      await conexion.rollback();
      return 0;
    }

    const [unidades] = await conexion.query(
      "SELECT COALESCE(SUM(cantidad), 0) AS unidades FROM detalle_orden WHERE orden_id = ?",
      [id],
    );

    await conexion.query(
      `INSERT INTO cancelaciones
         (orden_id, tipo, cantidad, valor, motivo, estado_orden, usuario_id, usuario_nombre)
       VALUES (?, 'ORDEN', ?, ?, ?, ?, ?, ?)`,
      [id, Number(unidades[0].unidades), ordenes[0].subtotal, motivo, desde, usuario_id, usuario_nombre],
    );

    await conexion.commit();
    return 1;
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

// Quita unidades de un producto de un pedido que NO está pagado (aunque ya se haya entregado:
// por ejemplo, si salió algo mal en el producto). La línea baja de cantidad (o desaparece), el
// total se recalcula y el motivo queda guardado. Si ya no queda ningún producto, el pedido
// queda CANCELADO (y libera la mesa). Bloquea la fila del pedido, igual que agregarProductos y
// el cobro, así que no se cruza con ellos.
async function cancelarProducto(
  orden_id,
  { detalle_id, cantidad, motivo, usuario_id, usuario_nombre },
) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ordenes] = await conexion.query(
      "SELECT id, estado, estado_pago FROM ordenes WHERE id = ? FOR UPDATE",
      [orden_id],
    );

    if (ordenes.length === 0) throw new CancelacionError(404, "Orden no encontrada");
    const orden = ordenes[0];

    if (orden.estado === "CANCELADA") {
      throw new CancelacionError(409, "La orden ya está cancelada");
    }
    if (orden.estado_pago === "PAGADA") {
      throw new CancelacionError(
        409,
        "La orden ya está pagada: pide la devolución del producto (el administrador la aprueba)",
      );
    }

    const [lineas] = await conexion.query(
      "SELECT * FROM detalle_orden WHERE id = ? AND orden_id = ? FOR UPDATE",
      [detalle_id, orden_id],
    );
    if (lineas.length === 0) {
      throw new CancelacionError(404, "Ese producto no está en la orden");
    }
    const linea = lineas[0];

    const cantidadLinea = Number(linea.cantidad);
    const quitar = cantidad === undefined ? cantidadLinea : cantidad;
    if (!(quitar >= 1 && quitar <= cantidadLinea)) {
      throw new CancelacionError(
        400,
        `La cantidad a cancelar debe estar entre 1 y ${cantidadLinea}`,
      );
    }

    const precio = Number(linea.precio_unitario);
    const restante = cantidadLinea - quitar;

    if (restante === 0) {
      await conexion.query("DELETE FROM detalle_orden WHERE id = ?", [linea.id]);
    } else {
      await conexion.query(
        "UPDATE detalle_orden SET cantidad = ?, subtotal = ? WHERE id = ?",
        [restante, precio * restante, linea.id],
      );
    }

    // Los totales se recalculan siempre desde las líneas: nunca se desfasan
    const [suma] = await conexion.query(
      "SELECT COALESCE(SUM(subtotal), 0) AS total, COUNT(*) AS lineas FROM detalle_orden WHERE orden_id = ?",
      [orden_id],
    );
    const total = Number(suma[0].total);
    const sinProductos = Number(suma[0].lineas) === 0;

    // Para el inventario: lo cancelado solo vuelve si todavía no salió de cocina (el pedido sigue
    // en preparación y esa línea es de la última tanda, la que cocina tiene en marcha)
    const [maxima] = await conexion.query(
      "SELECT COALESCE(MAX(ronda), 0) AS ronda FROM detalle_orden WHERE orden_id = ?",
      [orden_id],
    );
    const rondaMasNueva = Math.max(Number(maxima[0].ronda), Number(linea.ronda));
    const devolverInventario = orden.estado === "PENDIENTE" && Number(linea.ronda) === rondaMasNueva;

    await conexion.query(
      `UPDATE ordenes SET subtotal = ?, total = ?,
          estado = CASE WHEN ? THEN 'CANCELADA' ELSE estado END
       WHERE id = ?`,
      [total, total, sinProductos ? 1 : 0, orden_id],
    );

    const [cancelacion] = await conexion.query(
      `INSERT INTO cancelaciones
         (orden_id, tipo, detalle_id, producto_id, nombre_producto, cantidad, valor, motivo,
          estado_orden, usuario_id, usuario_nombre)
       VALUES (?, 'PRODUCTO', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orden_id,
        linea.id,
        linea.producto_id,
        linea.nombre_producto,
        quitar,
        precio * quitar,
        motivo,
        orden.estado,
        usuario_id,
        usuario_nombre,
      ],
    );

    await conexion.commit();

    return {
      cancelado: precio * quitar,
      subtotal: total,
      total,
      orden_cancelada: sinProductos,
      estado: sinProductos ? "CANCELADA" : orden.estado,
      // Datos para el inventario (el controlador no los devuelve al navegador)
      inventario: {
        cancelacion_id: Number(cancelacion.insertId),
        producto_id: Number(linea.producto_id),
        unidades: quitar,
        devolver: devolverInventario,
      },
    };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

async function getCancelacionesDeOrden(orden_id) {
  const [filas] = await conection.query(
    "SELECT * FROM cancelaciones WHERE orden_id = ? ORDER BY id",
    [orden_id],
  );
  return filas;
}

// Para el administrador: desde / hasta (YYYY-MM-DD, ambas incluidas) y opcionalmente un pedido o un tipo
async function getCancelaciones({ desde, hasta, orden_id, tipo, limite = 500 }) {
  const condiciones = [
    "c.creada_en >= ?",
    "c.creada_en < DATE_ADD(?, INTERVAL 1 DAY)",
  ];
  const valores = [desde, hasta];

  if (orden_id) {
    condiciones.push("c.orden_id = ?");
    valores.push(orden_id);
  }
  if (tipo) {
    condiciones.push("c.tipo = ?");
    valores.push(tipo);
  }

  const [filas] = await conection.query(
    `
        SELECT c.*, o.codigo, o.mesa, o.estado_pago
        FROM cancelaciones c
        JOIN ordenes o ON o.id = c.orden_id
        WHERE ${condiciones.join(" AND ")}
        ORDER BY c.id DESC
        LIMIT ?
    `,
    [...valores, limite],
  );

  return filas;
}

// Cancelaciones hechas por un usuario entre dos momentos (la ventana de un turno)
async function getCancelacionesDeUsuario({ usuario_id, desde, hasta, limite = 500 }) {
  const [filas] = await conection.query(
    `
        SELECT c.*, o.codigo, o.mesa, o.estado_pago
        FROM cancelaciones c
        JOIN ordenes o ON o.id = c.orden_id
        WHERE c.usuario_id = ? AND c.creada_en >= ? AND c.creada_en <= ?
        ORDER BY c.id DESC
        LIMIT ?
    `,
    [usuario_id, desde, hasta, limite],
  );

  return filas;
}

// =========================================
// Cambiar un producto por otro en una orden YA PAGADA
// =========================================
// Lo llama el MS Facturación (que es quien maneja el dinero del cambio). En una transacción:
//   - saca `cantidad` unidades de la línea original (la línea desaparece si eran todas);
//   - agrega una línea nueva con el producto nuevo, en una tanda nueva (cocina la ve como algo
//     nuevo por preparar);
//   - recalcula los totales desde las líneas;
//   - si la orden estaba LISTA o ENTREGADA vuelve a PENDIENTE (en preparación), igual que
//     cuando se le agregan productos; sigue PAGADA;
//   - deja el registro del cambio (con la misma `referencia` que guarda facturación).
// Bloquea la fila de la orden, así que no se cruza con agregar, cancelar ni cobrar.
// `producto` ya viene validado por el controlador: { id, nombre, precio } (precio en pesos).
class CambioError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

async function cambiarProducto(
  orden_id,
  { detalle_id, cantidad, producto, referencia, usuario_id, usuario_nombre },
) {
  const conexion = await conection.getConnection();

  try {
    await conexion.beginTransaction();

    const [ordenes] = await conexion.query(
      "SELECT id, estado, estado_pago FROM ordenes WHERE id = ? FOR UPDATE",
      [orden_id],
    );

    if (ordenes.length === 0) throw new CambioError(404, "Orden no encontrada");
    const orden = ordenes[0];

    if (orden.estado === "CANCELADA") {
      throw new CambioError(409, "La orden está anulada o cancelada: no se puede cambiar un producto");
    }
    if (orden.estado_pago !== "PAGADA") {
      throw new CambioError(
        409,
        "Solo se cambia un producto de una orden ya pagada; si no está pagada, cancela el producto y agrega el nuevo",
      );
    }

    const [lineas] = await conexion.query(
      "SELECT * FROM detalle_orden WHERE id = ? AND orden_id = ? FOR UPDATE",
      [detalle_id, orden_id],
    );
    if (lineas.length === 0) throw new CambioError(404, "Ese producto no está en la orden");
    const linea = lineas[0];

    const cantidadLinea = Number(linea.cantidad);
    const cambiar = cantidad === undefined ? cantidadLinea : cantidad;
    if (!(cambiar >= 1 && cambiar <= cantidadLinea)) {
      throw new CambioError(400, `La cantidad a cambiar debe estar entre 1 y ${cantidadLinea}`);
    }
    if (Number(linea.producto_id) === Number(producto.id)) {
      throw new CambioError(400, "El producto nuevo es el mismo que ya tiene el pedido");
    }

    const precioAnterior = Number(linea.precio_unitario);
    const [maxima] = await conexion.query(
      "SELECT COALESCE(MAX(ronda), 0) AS ronda FROM detalle_orden WHERE orden_id = ?",
      [orden_id],
    );
    const ronda = Number(maxima[0].ronda) + 1;

    if (cambiar === cantidadLinea) {
      await conexion.query("DELETE FROM detalle_orden WHERE id = ?", [linea.id]);
    } else {
      await conexion.query("UPDATE detalle_orden SET cantidad = ?, subtotal = ? WHERE id = ?", [
        cantidadLinea - cambiar,
        precioAnterior * (cantidadLinea - cambiar),
        linea.id,
      ]);
    }

    const [nueva] = await conexion.query(
      `INSERT INTO detalle_orden
         (orden_id, producto_id, nombre_producto, precio_unitario, cantidad, subtotal, ronda)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [orden_id, producto.id, producto.nombre, producto.precio, cambiar, producto.precio * cambiar, ronda],
    );

    // Los totales se recalculan siempre desde las líneas: nunca se desfasan.
    // Al volver a PENDIENTE una orden entregada, su mesa se vuelve a ocupar: si otra orden ya
    // la tomó, el índice único lo rechaza.
    try {
      await conexion.query(
        `UPDATE ordenes
         SET subtotal = (SELECT SUM(subtotal) FROM detalle_orden WHERE orden_id = ?),
             total = (SELECT SUM(subtotal) FROM detalle_orden WHERE orden_id = ?),
             estado = CASE WHEN estado IN ('LISTA', 'ENTREGADA') THEN 'PENDIENTE' ELSE estado END
         WHERE id = ?`,
        [orden_id, orden_id, orden_id],
      );
    } catch (error) {
      if (esDuplicado(error)) {
        throw new CambioError(
          409,
          "La mesa ya fue ocupada por otro pedido: no se puede devolver este pedido a preparación. Espera a que se libere",
        );
      }
      throw error;
    }

    try {
      await conexion.query(
        `INSERT INTO cambios_producto
           (referencia, orden_id, detalle_anterior_id, detalle_nuevo_id, producto_anterior_id,
            nombre_anterior, precio_anterior, producto_nuevo_id, nombre_nuevo, precio_nuevo,
            cantidad, estado_orden, usuario_id, usuario_nombre)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          referencia,
          orden_id,
          linea.id,
          nueva.insertId,
          linea.producto_id,
          linea.nombre_producto,
          precioAnterior,
          producto.id,
          producto.nombre,
          producto.precio,
          cambiar,
          orden.estado,
          usuario_id,
          usuario_nombre,
        ],
      );
    } catch (error) {
      if (esDuplicado(error)) {
        throw new CambioError(409, "Este cambio ya se había registrado");
      }
      throw error;
    }

    const [actual] = await conexion.query(
      "SELECT subtotal, total, estado FROM ordenes WHERE id = ?",
      [orden_id],
    );

    await conexion.commit();

    return {
      detalle_anterior_id: Number(linea.id),
      detalle_nuevo_id: Number(nueva.insertId),
      producto_anterior_id: Number(linea.producto_id),
      nombre_anterior: linea.nombre_producto,
      precio_anterior: precioAnterior,
      producto_nuevo_id: Number(producto.id),
      nombre_nuevo: producto.nombre,
      precio_nuevo: producto.precio,
      cantidad: cambiar,
      diferencia: (producto.precio - precioAnterior) * cambiar,
      estado_antes: orden.estado,
      estado: actual[0].estado,
      reabierta: actual[0].estado !== orden.estado,
      subtotal: Number(actual[0].subtotal),
      total: Number(actual[0].total),
    };
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    throw error;
  } finally {
    conexion.release();
  }
}

async function getCambiosDeOrden(orden_id) {
  const [filas] = await conection.query(
    "SELECT * FROM cambios_producto WHERE orden_id = ? ORDER BY id",
    [orden_id],
  );
  return filas;
}

// Fecha de hoy (YYYY-MM-DD) en la zona horaria de la base de datos (Colombia)
async function getFechaHoy(diasAtras = 0) {
  const [filas] = await conection.query(
    "SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') AS fecha",
    [diasAtras],
  );
  return filas[0].fecha;
}

// Productos vendidos entre dos fechas (YYYY-MM-DD, ambas incluidas): solo pedidos ya pagados y no
// anulados ni cancelados. Cuenta por el día en que se tomó el pedido (el pago no guarda su propia
// fecha aquí). Los productos que se cancelaron de un pedido ya no están en el detalle.
async function getProductosVendidos({ desde, hasta }) {
  const donde = `o.estado_pago = 'PAGADA' AND o.estado <> 'CANCELADA'
    AND o.fecha_creacion >= ? AND o.fecha_creacion < DATE_ADD(?, INTERVAL 1 DAY)`;

  const [productos] = await conection.query(
    `SELECT d.producto_id, MAX(d.nombre_producto) AS nombre,
            SUM(d.cantidad) AS cantidad, SUM(d.subtotal) AS total
     FROM detalle_orden d
     JOIN ordenes o ON o.id = d.orden_id
     WHERE ${donde}
     GROUP BY d.producto_id
     ORDER BY cantidad DESC, total DESC, nombre`,
    [desde, hasta],
  );

  const [cuenta] = await conection.query(
    `SELECT COUNT(*) AS ordenes FROM ordenes o WHERE ${donde}`,
    [desde, hasta],
  );

  return { productos, ordenes: Number(cuenta[0].ordenes) };
}

// =========================================
// Eliminar orden
// =========================================
async function deleteOrden(id) {
  const result = await conection.query(
    `
        DELETE FROM ordenes
        WHERE id = ?
    `,
    [id],
  );

  return result[0];
}

module.exports = {
  getOrdenes,
  getOrdenById,
  getMesas,
  getMesa,
  fijarCantidadMesas,
  createOrdenConDetalle,
  agregarProductos,
  getDetalleOrden,
  cambiarEstado,
  marcarPagada,
  revertirPago,
  anularPagada,
  getAbiertas,
  cancelarOrden,
  cancelarProducto,
  getCancelacionesDeOrden,
  getCancelaciones,
  getCancelacionesDeUsuario,
  cambiarProducto,
  getCambiosDeOrden,
  getFechaHoy,
  getProductosVendidos,
  CancelacionError,
  CambioError,
  deleteOrden,
  esDuplicado,
  MesaOcupadaError,
  MesasOcupadasError,
  OrdenNoModificableError,
};
