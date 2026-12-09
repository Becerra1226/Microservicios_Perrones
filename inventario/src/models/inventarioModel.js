const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Un error con un mensaje para quien usa la pantalla (y el código HTTP que le toca)
class InventarioError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// Las cantidades llevan 4 decimales como máximo; se redondea para que las sumas de decimales
// de JavaScript (0.1 + 0.2) no dejen restos.
const redondear = (valor, decimales = 4) => {
  const f = 10 ** decimales;
  return Math.round((Number(valor) + Number.EPSILON) * f) / f;
};

function aInsumo(fila) {
  const stock = Number(fila.stock);
  const minimo = Number(fila.minimo);
  let estado = "OK";
  if (stock <= 0) estado = "AGOTADO";
  else if (minimo > 0 && stock <= minimo) estado = "BAJO";

  return {
    id: Number(fila.id),
    nombre: fila.nombre,
    unidad: fila.unidad,
    tipo: fila.tipo,
    stock,
    minimo,
    costo_promedio: Number(fila.costo_promedio),
    valor: redondear(Math.max(stock, 0) * Number(fila.costo_promedio), 2),
    activo: Boolean(fila.activo),
    estado,
    // Solo cuando la consulta lo trae (la lista): si ya tiene historial no se le puede cambiar la unidad
    ...(fila.movimientos === undefined ? {} : { tiene_movimientos: Number(fila.movimientos) > 0 }),
  };
}

// =========================================
// Insumos
// =========================================
async function listarInsumos({ incluirInactivos = false } = {}) {
  const [filas] = await conection.query(
    `SELECT i.*, (SELECT COUNT(*) FROM movimientos m WHERE m.insumo_id = i.id) AS movimientos
     FROM insumos i ${incluirInactivos ? "" : "WHERE i.activo = 1"} ORDER BY i.nombre`,
  );
  return filas.map(aInsumo);
}

async function getInsumo(id, conexion = conection) {
  const [filas] = await conexion.query("SELECT * FROM insumos WHERE id = ?", [id]);
  return filas[0] ? aInsumo(filas[0]) : null;
}

async function crearInsumo({ nombre, unidad, tipo, minimo }) {
  try {
    const [r] = await conection.query(
      "INSERT INTO insumos (nombre, unidad, tipo, minimo) VALUES (?, ?, ?, ?)",
      [nombre, unidad, tipo, minimo],
    );
    return getInsumo(r.insertId);
  } catch (error) {
    if (esDuplicado(error)) throw await errorDeNombreRepetido(nombre);
    throw error;
  }
}

// El nombre es único también entre los archivados: si el repetido está archivado se avisa dónde restaurarlo
async function errorDeNombreRepetido(nombre) {
  const [filas] = await conection.query("SELECT activo FROM insumos WHERE nombre = ?", [nombre]);
  return new InventarioError(
    409,
    filas[0] && !filas[0].activo
      ? `Ya hay un insumo archivado llamado "${nombre}": restáuralo desde "Ver archivados"`
      : `Ya existe un insumo llamado "${nombre}"`,
  );
}

// Cambia nombre, mínimo o si está activo. La unidad solo se cambia mientras el insumo no tenga
// movimientos: si no, las cantidades que ya se anotaron cambiarían de significado.
async function actualizarInsumo(id, cambios) {
  const conexion = await conection.getConnection();
  try {
    await conexion.beginTransaction();
    const [filas] = await conexion.query("SELECT * FROM insumos WHERE id = ? FOR UPDATE", [id]);
    if (filas.length === 0) throw new InventarioError(404, "Insumo no encontrado");
    const actual = filas[0];

    if (cambios.unidad !== undefined && cambios.unidad !== actual.unidad) {
      const [movs] = await conexion.query("SELECT COUNT(*) AS n FROM movimientos WHERE insumo_id = ?", [id]);
      if (Number(movs[0].n) > 0) {
        throw new InventarioError(
          409,
          "La unidad no se puede cambiar porque este insumo ya tiene movimientos",
        );
      }
    }

    if (cambios.activo === false) {
      const [usos] = await conexion.query("SELECT COUNT(*) AS n FROM recetas WHERE insumo_id = ?", [id]);
      if (Number(usos[0].n) > 0) {
        throw new InventarioError(
          409,
          "Este insumo está en recetas: quítalo de ellas antes de desactivarlo",
        );
      }
    }

    const campos = [];
    const valores = [];
    for (const campo of ["nombre", "unidad", "minimo", "activo"]) {
      if (cambios[campo] !== undefined) {
        campos.push(`${campo} = ?`);
        valores.push(campo === "activo" ? (cambios[campo] ? 1 : 0) : cambios[campo]);
      }
    }
    if (campos.length > 0) {
      await conexion.query(`UPDATE insumos SET ${campos.join(", ")} WHERE id = ?`, [...valores, id]);
    }

    await conexion.commit();
    return getInsumo(id);
  } catch (error) {
    try {
      await conexion.rollback();
    } catch (errorRollback) {
      console.error("Error al deshacer la transacción", errorRollback);
    }
    if (esDuplicado(error)) throw await errorDeNombreRepetido(cambios.nombre);
    throw error;
  } finally {
    conexion.release();
  }
}

// Eliminar un insumo. Si está en alguna receta no se toca (la receta dejaría de descontarlo). Si nunca se usó
// (sin movimientos ni producciones) se borra de verdad; si ya tiene historial se ARCHIVA: sale de las existencias y
// de los conteos, pero su historial y sus costos se conservan y se puede restaurar.
// Devuelve { resultado: "ELIMINADO" | "ARCHIVADO", nombre, insumo }.
async function eliminarInsumo(id) {
  const conexion = await conection.getConnection();
  let resultado;
  let nombre;
  try {
    await conexion.beginTransaction();
    const [filas] = await conexion.query("SELECT * FROM insumos WHERE id = ? FOR UPDATE", [id]);
    if (filas.length === 0) throw new InventarioError(404, "Insumo no encontrado");
    const actual = filas[0];
    nombre = actual.nombre;

    const [enRecetas] = await conexion.query("SELECT COUNT(*) AS n FROM recetas WHERE insumo_id = ?", [id]);
    const n = Number(enRecetas[0].n);
    if (n > 0) {
      throw new InventarioError(
        409,
        `"${actual.nombre}" está en la receta de ${n} ${n === 1 ? "producto" : "productos"}: quítalo de ${n === 1 ? "ella" : "ellas"} (pestaña Recetas) antes de eliminarlo`,
      );
    }

    const [movs] = await conexion.query("SELECT COUNT(*) AS n FROM movimientos WHERE insumo_id = ?", [id]);
    const [prods] = await conexion.query(
      "SELECT COUNT(*) AS n FROM producciones WHERE insumo_origen_id = ? OR insumo_resultado_id = ?",
      [id, id],
    );
    if (Number(movs[0].n) > 0 || Number(prods[0].n) > 0) {
      if (actual.activo) await conexion.query("UPDATE insumos SET activo = 0 WHERE id = ?", [id]);
      resultado = "ARCHIVADO";
    } else {
      await conexion.query("DELETE FROM insumos WHERE id = ?", [id]);
      resultado = "ELIMINADO";
    }
    await conexion.commit();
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
  return { resultado, nombre, insumo: resultado === "ARCHIVADO" ? await getInsumo(id) : null };
}

// =========================================
// Movimientos (todo cambio de stock pasa por aquí)
// =========================================
// Bloquea el insumo, calcula el stock nuevo, lo guarda y deja el movimiento. Debe llamarse dentro
// de una transacción. Los insumos se bloquean siempre en orden de id para que dos operaciones
// que toquen los mismos insumos no se queden esperando una a la otra.
async function aplicarMovimiento(conexion, m) {
  const [filas] = await conexion.query("SELECT * FROM insumos WHERE id = ? FOR UPDATE", [m.insumo_id]);
  if (filas.length === 0) throw new InventarioError(404, "Insumo no encontrado");
  const insumo = filas[0];

  if (m.exigirActivo && !insumo.activo) {
    throw new InventarioError(409, `El insumo "${insumo.nombre}" está desactivado`);
  }

  const antes = Number(insumo.stock);
  const despues = redondear(antes + m.cantidad);

  if (m.noNegativo && despues < 0) {
    throw new InventarioError(
      409,
      `No hay suficiente ${insumo.nombre}: hay ${antes} ${insumo.unidad} y se piden ${redondear(-m.cantidad)}. ` +
        "Registra primero la compra o haz un conteo físico.",
    );
  }

  let costoPromedio = Number(insumo.costo_promedio);
  if (m.nuevoCosto) {
    // Promedio ponderado: lo que ya había (si es positivo) y lo que entra
    const base = Math.max(antes, 0);
    const total = base + m.cantidad;
    costoPromedio = total > 0 ? redondear((base * costoPromedio + m.nuevoCosto.total) / total) : 0;
  }

  if (m.quitarCosto) {
    // Anular una compra: el valor que quedaba en bodega pierde lo que costó esa compra. Si ya no
    // queda nada, el costo promedio se deja como estaba.
    const restante = despues;
    const valor = Math.max(antes, 0) * costoPromedio - m.quitarCosto.total;
    costoPromedio = restante > 0 ? redondear(Math.max(valor, 0) / restante) : costoPromedio;
  }

  await conexion.query("UPDATE insumos SET stock = ?, costo_promedio = ? WHERE id = ?", [
    despues,
    costoPromedio,
    m.insumo_id,
  ]);

  const costoUnitario = m.costo_unitario !== undefined ? m.costo_unitario : Number(insumo.costo_promedio);
  const [r] = await conexion.query(
    `INSERT INTO movimientos
       (insumo_id, tipo, cantidad, stock_despues, costo_unitario, costo_total, motivo, referencia,
        produccion_id, anula_id, usuario_id, usuario_nombre)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      m.insumo_id,
      m.tipo,
      m.cantidad,
      despues,
      costoUnitario,
      m.costo_total !== undefined ? m.costo_total : redondear(Math.abs(m.cantidad) * costoUnitario, 2),
      m.motivo || null,
      m.referencia || null,
      m.produccion_id || null,
      m.anula_id || null,
      m.usuario_id || null,
      m.usuario_nombre || null,
    ],
  );

  return {
    movimiento_id: r.insertId,
    insumo: { ...aInsumo({ ...insumo, stock: despues, costo_promedio: costoPromedio }) },
    antes,
    despues,
    costo_unitario: costoUnitario === null ? null : Number(costoUnitario),
  };
}

// Corre una operación dentro de una transacción
async function enTransaccion(trabajo) {
  const conexion = await conection.getConnection();
  try {
    await conexion.beginTransaction();
    const resultado = await trabajo(conexion);
    await conexion.commit();
    return resultado;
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

// Compra / entrada: llegó mercancía. El costo total pagado actualiza el costo promedio.
// Si no se sabe cuánto costó (costo_total null), sube el stock pero el costo promedio no cambia y el
// movimiento queda sin costo: poner 0 bajaría el promedio de lo que ya había.
async function registrarCompra({ insumo_id, cantidad, costo_total = null, motivo, usuario }) {
  const sinCosto = costo_total === null || costo_total === undefined;
  return enTransaccion(async (conexion) => {
    const r = await aplicarMovimiento(conexion, {
      insumo_id,
      tipo: "COMPRA",
      cantidad,
      costo_unitario: sinCosto ? null : redondear(costo_total / cantidad),
      costo_total: sinCosto ? null : costo_total,
      nuevoCosto: sinCosto ? undefined : { total: costo_total },
      motivo,
      usuario_id: usuario.id,
      usuario_nombre: usuario.nombre,
      exigirActivo: true,
    });
    return r;
  });
}

// Une la compra con el gasto que se anotó en turnos, para poder quitarlo si la compra se anula.
async function vincularGasto(movimiento_id, gasto_id) {
  await conection.query("UPDATE movimientos SET gasto_id = ? WHERE id = ?", [gasto_id, movimiento_id]);
}

// Un movimiento suelto (con el nombre y la unidad de su insumo), o null si no existe
async function getMovimiento(id, conexion = conection) {
  const [filas] = await conexion.query(
    `SELECT m.*, i.nombre AS insumo_nombre, i.unidad AS insumo_unidad
       FROM movimientos m JOIN insumos i ON i.id = m.insumo_id WHERE m.id = ?`,
    [id],
  );
  if (filas.length === 0) return null;
  const f = filas[0];
  return {
    id: Number(f.id),
    insumo_id: Number(f.insumo_id),
    insumo_nombre: f.insumo_nombre,
    insumo_unidad: f.insumo_unidad,
    tipo: f.tipo,
    cantidad: Number(f.cantidad),
    costo_total: f.costo_total === null ? null : Number(f.costo_total),
    usuario_id: f.usuario_id === null ? null : Number(f.usuario_id),
    usuario_nombre: f.usuario_nombre,
    creado_en: f.creado_en,
    anulado_por_id: f.anulado_por_id === null ? null : Number(f.anulado_por_id),
    gasto_id: f.gasto_id === null ? null : Number(f.gasto_id),
  };
}

// Anula un ingreso (compra): resta lo que había entrado, con un movimiento contrario (el ingreso
// original no se borra: queda marcado como anulado y con el motivo en el historial). No se puede si
// ya se usó parte de esa mercancía (el stock ya no alcanza para restarla).
async function anularCompra({ movimiento_id, motivo, usuario }) {
  return enTransaccion(async (conexion) => {
    const [filas] = await conexion.query("SELECT * FROM movimientos WHERE id = ? FOR UPDATE", [movimiento_id]);
    if (filas.length === 0) throw new InventarioError(404, "Movimiento no encontrado");
    const mov = filas[0];
    if (mov.tipo !== "COMPRA") throw new InventarioError(400, "Solo se puede anular un ingreso de mercancía");
    if (mov.anulado_por_id !== null) throw new InventarioError(409, "Ese ingreso ya fue anulado");

    const [insumos] = await conexion.query("SELECT * FROM insumos WHERE id = ? FOR UPDATE", [mov.insumo_id]);
    const insumo = insumos[0];
    const cantidad = Number(mov.cantidad);
    if (Number(insumo.stock) < cantidad) {
      throw new InventarioError(
        409,
        `No se puede anular: ese ingreso fue de ${cantidad} ${insumo.unidad} de ${insumo.nombre} y ya solo quedan ${Number(insumo.stock)}. ` +
          "Parte de esa mercancía ya se usó; si algo se dañó, regístralo como merma.",
      );
    }

    const costoTotal = mov.costo_total === null ? null : Number(mov.costo_total);
    const r = await aplicarMovimiento(conexion, {
      insumo_id: mov.insumo_id,
      tipo: "ANULACION_COMPRA",
      cantidad: -cantidad,
      costo_unitario: mov.costo_unitario === null ? null : Number(mov.costo_unitario),
      costo_total: costoTotal,
      quitarCosto: costoTotal === null ? undefined : { total: costoTotal },
      anula_id: mov.id,
      motivo,
      usuario_id: usuario.id,
      usuario_nombre: usuario.nombre,
    });
    await conexion.query("UPDATE movimientos SET anulado_por_id = ? WHERE id = ?", [r.movimiento_id, mov.id]);
    return { ...r, anulado_id: Number(mov.id), costo_total: costoTotal, gasto_id: mov.gasto_id === null ? null : Number(mov.gasto_id) };
  });
}

// Merma: algo que se dañó, se cayó o se regaló. No puede ser más de lo que hay.
async function registrarMerma({ insumo_id, cantidad, motivo, usuario }) {
  return enTransaccion((conexion) =>
    aplicarMovimiento(conexion, {
      insumo_id,
      tipo: "MERMA",
      cantidad: -cantidad,
      motivo,
      noNegativo: true,
      usuario_id: usuario.id,
      usuario_nombre: usuario.nombre,
    }),
  );
}

// Producción: se gasta un insumo (ej: 10 kg de carne) y se obtiene otro (ej: 60 bolsas).
// Si se dice cuánto pesa cada bolsa, se calcula cuánto se perdió al porcionar. El costo de lo
// gastado pasa a lo producido (queda el costo por bolsa).
async function registrarProduccion({
  origen_id,
  cantidad_usada,
  resultado_id,
  cantidad_obtenida,
  peso_por_unidad,
  notas,
  usuario,
}) {
  if (origen_id === resultado_id) {
    throw new InventarioError(400, "Lo que se gasta y lo que se produce deben ser insumos distintos");
  }

  return enTransaccion(async (conexion) => {
    // Siempre en orden de id para no cruzarse con otra producción
    const [primero, segundo] = [origen_id, resultado_id].sort((a, b) => a - b);
    await conexion.query("SELECT id FROM insumos WHERE id IN (?, ?) ORDER BY id FOR UPDATE", [primero, segundo]);

    const origen = await getInsumo(origen_id, conexion);
    const resultado = await getInsumo(resultado_id, conexion);
    if (!origen || !resultado) throw new InventarioError(404, "Insumo no encontrado");
    if (!resultado.activo) {
      throw new InventarioError(409, `El insumo "${resultado.nombre}" está desactivado`);
    }

    const costoTotal = redondear(cantidad_usada * Math.max(origen.costo_promedio, 0), 2);
    const perdida = peso_por_unidad
      ? redondear(cantidad_usada - cantidad_obtenida * peso_por_unidad)
      : null;

    if (perdida !== null && perdida < 0) {
      throw new InventarioError(
        400,
        `Las ${cantidad_obtenida} unidades de ${peso_por_unidad} ${origen.unidad} pesan más de lo que se gastó (${cantidad_usada} ${origen.unidad}). Revisa los números.`,
      );
    }

    const [prod] = await conexion.query(
      `INSERT INTO producciones
         (insumo_origen_id, cantidad_usada, insumo_resultado_id, cantidad_obtenida, peso_por_unidad,
          perdida, costo_total, notas, usuario_id, usuario_nombre)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        origen_id,
        cantidad_usada,
        resultado_id,
        cantidad_obtenida,
        peso_por_unidad || null,
        perdida,
        costoTotal,
        notas || null,
        usuario.id,
        usuario.nombre,
      ],
    );

    const salida = await aplicarMovimiento(conexion, {
      insumo_id: origen_id,
      tipo: "PRODUCCION_SALIDA",
      cantidad: -cantidad_usada,
      motivo: `Producción #${prod.insertId}: ${cantidad_obtenida} ${resultado.unidad} de ${resultado.nombre}`,
      produccion_id: prod.insertId,
      noNegativo: true,
      usuario_id: usuario.id,
      usuario_nombre: usuario.nombre,
    });

    const entrada = await aplicarMovimiento(conexion, {
      insumo_id: resultado_id,
      tipo: "PRODUCCION_ENTRADA",
      cantidad: cantidad_obtenida,
      costo_unitario: redondear(costoTotal / cantidad_obtenida),
      costo_total: costoTotal,
      nuevoCosto: { total: costoTotal },
      motivo: `Producción #${prod.insertId}: se gastaron ${cantidad_usada} ${origen.unidad} de ${origen.nombre}`,
      produccion_id: prod.insertId,
      usuario_id: usuario.id,
      usuario_nombre: usuario.nombre,
    });

    return {
      id: prod.insertId,
      origen: salida.insumo,
      resultado: entrada.insumo,
      cantidad_usada,
      cantidad_obtenida,
      peso_por_unidad: peso_por_unidad || null,
      perdida,
      costo_total: costoTotal,
      costo_por_unidad: redondear(costoTotal / cantidad_obtenida),
    };
  });
}

// Conteo físico: la persona cuenta lo que hay y el sistema se ajusta a eso, dejando la diferencia
// registrada con su nombre. items: [{ insumo_id, contado }]
async function registrarConteo({ items, nota, usuario }) {
  return enTransaccion(async (conexion) => {
    const ordenados = [...items].sort((a, b) => a.insumo_id - b.insumo_id);
    const resultado = [];

    for (const item of ordenados) {
      const [filas] = await conexion.query("SELECT stock FROM insumos WHERE id = ? FOR UPDATE", [item.insumo_id]);
      if (filas.length === 0) throw new InventarioError(404, `El insumo ${item.insumo_id} no existe`);

      const diferencia = redondear(item.contado - Number(filas[0].stock));
      const r = await aplicarMovimiento(conexion, {
        insumo_id: item.insumo_id,
        tipo: "CONTEO",
        cantidad: diferencia,
        motivo: nota || "Conteo físico",
        usuario_id: usuario.id,
        usuario_nombre: usuario.nombre,
      });
      resultado.push({
        insumo_id: item.insumo_id,
        nombre: r.insumo.nombre,
        unidad: r.insumo.unidad,
        antes: r.antes,
        contado: item.contado,
        diferencia,
      });
    }
    return resultado;
  });
}

// =========================================
// Historial
// =========================================
async function getMovimientos(insumo_id, { limite = 200, desde, hasta } = {}) {
  const condiciones = ["m.insumo_id = ?"];
  const valores = [insumo_id];
  if (desde) {
    condiciones.push("m.creado_en >= ?");
    valores.push(`${desde} 00:00:00`);
  }
  if (hasta) {
    condiciones.push("m.creado_en < DATE_ADD(?, INTERVAL 1 DAY)");
    valores.push(hasta);
  }
  const [filas] = await conection.query(
    `SELECT m.*, a.motivo AS anulacion_motivo, a.usuario_nombre AS anulacion_usuario, a.creado_en AS anulacion_en
       FROM movimientos m LEFT JOIN movimientos a ON a.id = m.anulado_por_id
      WHERE ${condiciones.join(" AND ")}
      ORDER BY m.id DESC LIMIT ?`,
    [...valores, limite],
  );
  return filas.map((f) => ({
    id: Number(f.id),
    tipo: f.tipo,
    cantidad: Number(f.cantidad),
    stock_despues: Number(f.stock_despues),
    costo_unitario: f.costo_unitario === null ? null : Number(f.costo_unitario),
    costo_total: f.costo_total === null ? null : Number(f.costo_total),
    motivo: f.motivo,
    referencia: f.referencia,
    produccion_id: f.produccion_id === null ? null : Number(f.produccion_id),
    usuario_id: f.usuario_id === null ? null : Number(f.usuario_id),
    usuario_nombre: f.usuario_nombre,
    creado_en: f.creado_en,
    anulado: f.anulado_por_id !== null && f.anulado_por_id !== undefined,
    anulacion: f.anulado_por_id ? { motivo: f.anulacion_motivo, usuario_nombre: f.anulacion_usuario, creado_en: f.anulacion_en } : null,
    anula_id: f.anula_id === null || f.anula_id === undefined ? null : Number(f.anula_id),
  }));
}

async function getProducciones({ limite = 100 } = {}) {
  const [filas] = await conection.query(
    `SELECT p.*, o.nombre AS origen_nombre, o.unidad AS origen_unidad,
            r.nombre AS resultado_nombre, r.unidad AS resultado_unidad
     FROM producciones p
     JOIN insumos o ON o.id = p.insumo_origen_id
     JOIN insumos r ON r.id = p.insumo_resultado_id
     ORDER BY p.id DESC LIMIT ?`,
    [limite],
  );
  return filas.map((f) => ({
    id: Number(f.id),
    origen: { id: Number(f.insumo_origen_id), nombre: f.origen_nombre, unidad: f.origen_unidad },
    resultado: { id: Number(f.insumo_resultado_id), nombre: f.resultado_nombre, unidad: f.resultado_unidad },
    cantidad_usada: Number(f.cantidad_usada),
    cantidad_obtenida: Number(f.cantidad_obtenida),
    peso_por_unidad: f.peso_por_unidad === null ? null : Number(f.peso_por_unidad),
    perdida: f.perdida === null ? null : Number(f.perdida),
    costo_total: Number(f.costo_total),
    costo_por_unidad: Number(f.cantidad_obtenida) > 0 ? redondear(Number(f.costo_total) / Number(f.cantidad_obtenida)) : 0,
    notas: f.notas,
    usuario_nombre: f.usuario_nombre,
    creado_en: f.creado_en,
  }));
}

// =========================================
// Recetas
// =========================================
// Devuelve las recetas agrupadas por producto, con el costo de una unidad (según el costo promedio
// actual de cada insumo).
async function getRecetas() {
  const [filas] = await conection.query(
    `SELECT r.producto_id, r.insumo_id, r.cantidad, i.nombre, i.unidad, i.costo_promedio, i.activo
     FROM recetas r JOIN insumos i ON i.id = r.insumo_id
     ORDER BY r.producto_id, i.nombre`,
  );
  const porProducto = new Map();
  for (const f of filas) {
    const id = Number(f.producto_id);
    if (!porProducto.has(id)) porProducto.set(id, { producto_id: id, ingredientes: [], costo: 0 });
    const receta = porProducto.get(id);
    const costo = redondear(Number(f.cantidad) * Number(f.costo_promedio), 2);
    receta.ingredientes.push({
      insumo_id: Number(f.insumo_id),
      nombre: f.nombre,
      unidad: f.unidad,
      cantidad: Number(f.cantidad),
      costo,
    });
    receta.costo = redondear(receta.costo + costo, 2);
  }
  return [...porProducto.values()];
}

// Reemplaza la receta de un producto. Una lista vacía la borra.
async function guardarReceta(producto_id, ingredientes) {
  return enTransaccion(async (conexion) => {
    if (ingredientes.length > 0) {
      const ids = ingredientes.map((i) => i.insumo_id);
      const [existentes] = await conexion.query("SELECT id, activo FROM insumos WHERE id IN (?)", [ids]);
      const mapa = new Map(existentes.map((e) => [Number(e.id), e]));
      for (const id of ids) {
        if (!mapa.has(id)) throw new InventarioError(404, `El insumo ${id} no existe`);
        if (!mapa.get(id).activo) throw new InventarioError(409, `El insumo ${id} está desactivado`);
      }
    }

    await conexion.query("DELETE FROM recetas WHERE producto_id = ?", [producto_id]);
    if (ingredientes.length > 0) {
      await conexion.query("INSERT INTO recetas (producto_id, insumo_id, cantidad) VALUES ?", [
        ingredientes.map((i) => [producto_id, i.insumo_id, i.cantidad]),
      ]);
    }
    return { producto_id, ingredientes: ingredientes.length };
  });
}

// =========================================
// Ventas (las pide el servicio de pedidos)
// =========================================
// Aplica la receta de cada producto de la tanda. Si la referencia ya se aplicó, no hace nada
// (así un reintento no descuenta dos veces). La venta NUNCA se bloquea por falta de stock: el
// stock puede quedar en cero o negativo y solo se devuelven avisos.
// lineas: [{ producto_id, cantidad }]
async function aplicarConsumo({ referencia, tipo, lineas, usuario }) {
  const signo = tipo === "VENTA" ? -1 : 1;
  const tipoMov = tipo === "VENTA" ? "VENTA" : "DEVOLUCION_VENTA";

  return enTransaccion(async (conexion) => {
    try {
      await conexion.query("INSERT INTO consumos (referencia, tipo) VALUES (?, ?)", [referencia, tipo]);
    } catch (error) {
      if (esDuplicado(error)) return { aplicado: false, repetido: true, avisos: [], sin_receta: [] };
      throw error;
    }

    const productos = [...new Set(lineas.map((l) => l.producto_id))];
    const [recetas] = await conexion.query(
      "SELECT producto_id, insumo_id, cantidad FROM recetas WHERE producto_id IN (?)",
      [productos],
    );

    const porProducto = new Map();
    for (const r of recetas) {
      const id = Number(r.producto_id);
      if (!porProducto.has(id)) porProducto.set(id, []);
      porProducto.get(id).push({ insumo_id: Number(r.insumo_id), cantidad: Number(r.cantidad) });
    }

    const sinReceta = productos.filter((id) => !porProducto.has(id));
    const total = new Map(); // insumo_id -> cantidad total
    for (const linea of lineas) {
      for (const ing of porProducto.get(linea.producto_id) || []) {
        total.set(ing.insumo_id, redondear((total.get(ing.insumo_id) || 0) + ing.cantidad * linea.cantidad));
      }
    }

    const avisos = [];
    for (const insumo_id of [...total.keys()].sort((a, b) => a - b)) {
      const r = await aplicarMovimiento(conexion, {
        insumo_id,
        tipo: tipoMov,
        cantidad: signo * total.get(insumo_id),
        referencia,
        motivo: tipo === "VENTA" ? "Pedido enviado a cocina" : "Cancelado antes de salir de cocina",
        usuario_id: usuario ? usuario.id : null,
        usuario_nombre: usuario ? usuario.nombre : null,
      });
      if (tipo === "VENTA" && r.insumo.estado !== "OK") {
        avisos.push({
          insumo_id,
          nombre: r.insumo.nombre,
          unidad: r.insumo.unidad,
          stock: r.insumo.stock,
          minimo: r.insumo.minimo,
          estado: r.insumo.estado,
        });
      }
    }

    return { aplicado: true, repetido: false, avisos, sin_receta: sinReceta };
  });
}

// Resumen para el menú: cuántos insumos están agotados o bajos
async function getAvisos() {
  const insumos = await listarInsumos();
  const agotados = insumos.filter((i) => i.estado === "AGOTADO");
  const bajos = insumos.filter((i) => i.estado === "BAJO");
  return {
    agotados: agotados.length,
    bajos: bajos.length,
    lista: [...agotados, ...bajos].map((i) => ({
      id: i.id,
      nombre: i.nombre,
      unidad: i.unidad,
      stock: i.stock,
      minimo: i.minimo,
      estado: i.estado,
    })),
  };
}

module.exports = {
  InventarioError,
  redondear,
  listarInsumos,
  getInsumo,
  crearInsumo,
  actualizarInsumo,
  eliminarInsumo,
  registrarCompra,
  vincularGasto,
  getMovimiento,
  anularCompra,
  registrarMerma,
  registrarProduccion,
  registrarConteo,
  getMovimientos,
  getProducciones,
  getRecetas,
  guardarReceta,
  aplicarConsumo,
  getAvisos,
};
