const mysql = require("mysql2/promise");
const { periodoAnterior, armarPeriodo, conAnterior, sumarDias } = require("../utils/gastosFijos");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Ya hay un turno abierto para ese usuario (lo garantiza un índice único)
class TurnoAbiertoError extends Error {}

// Error de categorías y gastos fijos con el código HTTP que corresponde
class GastoError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}


const COLUMNAS = `id, usuario_id, usuario_nombre, base_efectivo, conteo_apertura,
  base_esperada, diferencia_apertura, nota_apertura,
  efectivo_deja, efectivo_retirado, comprobantes_total, comprobantes_cantidad, comprobantes_nota,
  datafono_total, devoluciones_efectivo, devoluciones_tarjeta, devoluciones_transferencia,
  solicitudes_pendientes,
  gastos_efectivo, gastos_tarjeta, gastos_transferencia, gastos_cantidad,
  retiros_efectivo, ingresos_efectivo, movimientos_efectivo_cantidad,
  devoluciones_apartadas, devoluciones_apartadas_cantidad, borrador_actualizado_en,
  abierto_en, cerrado_en, estado, cerrado_por,
  facturas, total_ventas, total_propinas,
  ventas_efectivo, ventas_tarjeta, ventas_transferencia,
  incluye_base, efectivo_esperado, efectivo_contado, diferencia,
  conteo_cierre, notas`;

function esDuplicado(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

// Fecha de hoy (YYYY-MM-DD) en la zona horaria de la base de datos (Colombia)
async function getFechaHoy(diasAtras = 0) {
  const [filas] = await conection.query(
    "SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') AS fecha",
    [diasAtras],
  );
  return filas[0].fecha;
}

async function getTurnoAbierto(usuario_id) {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos WHERE usuario_id = ? AND estado = 'ABIERTO'`,
    [usuario_id],
  );
  return filas[0] || null;
}

// Cuántos turnos de caja hay abiertos ahora (de cualquier cajero). Lo usa ordenes para no dejar
// que un mesero tome pedidos si nadie tiene la caja abierta.
async function contarTurnosAbiertos() {
  const [filas] = await conection.query(
    "SELECT COUNT(*) AS cantidad FROM turnos WHERE estado = 'ABIERTO'",
  );
  return Number(filas[0].cantidad);
}

async function getTurnoById(id) {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos WHERE id = ?`,
    [id],
  );
  return filas[0] || null;
}

// El turno que se cerró más recientemente (de cualquier cajero): lo que dejó en la caja
// es lo que debería haber al abrir el siguiente.
async function getUltimoCierre() {
  const [filas] = await conection.query(
    `SELECT id, usuario_nombre, cerrado_en, efectivo_deja
     FROM turnos WHERE estado = 'CERRADO'
     ORDER BY cerrado_en DESC, id DESC LIMIT 1`,
  );
  return filas[0] || null;
}

async function abrirTurno({
  usuario_id,
  usuario_nombre,
  base,
  conteo,
  base_esperada,
  diferencia_apertura,
  nota_apertura,
}) {
  try {
    const [resultado] = await conection.query(
      `INSERT INTO turnos
         (usuario_id, usuario_nombre, base_efectivo, conteo_apertura,
          base_esperada, diferencia_apertura, nota_apertura)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        usuario_id,
        usuario_nombre,
        base,
        conteo ? JSON.stringify(conteo) : null,
        base_esperada,
        diferencia_apertura,
        nota_apertura,
      ],
    );
    return getTurnoById(resultado.insertId);
  } catch (error) {
    if (esDuplicado(error)) throw new TurnoAbiertoError();
    throw error;
  }
}

// Últimos turnos de un usuario (el más reciente primero)
// Sin fechas: los últimos `limite` turnos. Con desde y hasta (YYYY-MM-DD, ambas incluidas, por fecha de apertura):
// los de ese rango. Siempre solo los de ese usuario.
async function getTurnosDeUsuario(usuario_id, { limite = 15, desde, hasta } = {}) {
  const condiciones = ["usuario_id = ?"];
  const valores = [usuario_id];
  if (desde !== undefined && hasta !== undefined) {
    condiciones.push("abierto_en >= ?", "abierto_en < DATE_ADD(?, INTERVAL 1 DAY)");
    valores.push(desde, hasta);
  }
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos WHERE ${condiciones.join(" AND ")} ORDER BY id DESC LIMIT ?`,
    [...valores, limite],
  );
  return filas;
}

// Historial para el ADMIN. Filtra por fecha de apertura (ambas fechas incluidas).
async function listarTurnos({ desde, hasta, estado, usuarioId, limite = 200 }) {
  const condiciones = [
    "abierto_en >= ?",
    "abierto_en < DATE_ADD(?, INTERVAL 1 DAY)",
  ];
  const valores = [desde, hasta];

  if (estado) {
    condiciones.push("estado = ?");
    valores.push(estado);
  }
  if (usuarioId) {
    condiciones.push("usuario_id = ?");
    valores.push(usuarioId);
  }

  const [filas] = await conection.query(
    `SELECT ${COLUMNAS} FROM turnos
     WHERE ${condiciones.join(" AND ")}
     ORDER BY id DESC LIMIT ?`,
    [...valores, limite],
  );
  return filas;
}

// Cierra el turno y guarda la foto de las cifras. El "AND estado = 'ABIERTO'"
// evita cerrarlo dos veces si llegan dos cierres a la vez: devuelve false si ya estaba cerrado.
async function cerrarTurno(id, datos) {
  const [resultado] = await conection.query(
    `UPDATE turnos SET
        estado = 'CERRADO',
        cerrado_en = CURRENT_TIMESTAMP,
        cerrado_por = ?,
        facturas = ?, total_ventas = ?, total_propinas = ?,
        ventas_efectivo = ?, ventas_tarjeta = ?, ventas_transferencia = ?,
        incluye_base = ?, efectivo_esperado = ?, efectivo_contado = ?, diferencia = ?,
        efectivo_deja = ?, efectivo_retirado = ?,
        comprobantes_total = ?, comprobantes_cantidad = ?, comprobantes_nota = ?,
        datafono_total = ?,
        devoluciones_efectivo = ?, devoluciones_tarjeta = ?, devoluciones_transferencia = ?,
        solicitudes_pendientes = ?,
        gastos_efectivo = ?, gastos_tarjeta = ?, gastos_transferencia = ?, gastos_cantidad = ?,
        retiros_efectivo = ?, ingresos_efectivo = ?, movimientos_efectivo_cantidad = ?,
        devoluciones_apartadas = ?, devoluciones_apartadas_cantidad = ?,
        borrador_cierre = NULL, borrador_actualizado_en = NULL,
        conteo_cierre = ?, notas = ?
     WHERE id = ? AND estado = 'ABIERTO'`,
    [
      datos.cerrado_por,
      datos.facturas,
      datos.total_ventas,
      datos.total_propinas,
      datos.ventas_efectivo,
      datos.ventas_tarjeta,
      datos.ventas_transferencia,
      datos.incluye_base ? 1 : 0,
      datos.efectivo_esperado,
      datos.efectivo_contado,
      datos.diferencia,
      datos.efectivo_deja,
      datos.efectivo_retirado,
      datos.comprobantes_total,
      datos.comprobantes_cantidad,
      datos.comprobantes_nota,
      datos.datafono_total,
      datos.devoluciones_efectivo,
      datos.devoluciones_tarjeta,
      datos.devoluciones_transferencia,
      datos.solicitudes_pendientes,
      datos.gastos_efectivo,
      datos.gastos_tarjeta,
      datos.gastos_transferencia,
      datos.gastos_cantidad,
      datos.retiros_efectivo,
      datos.ingresos_efectivo,
      datos.movimientos_efectivo_cantidad,
      datos.devoluciones_apartadas,
      datos.devoluciones_apartadas_cantidad,
      JSON.stringify(datos.conteo_cierre),
      datos.notas,
      id,
    ],
  );
  return resultado.affectedRows === 1;
}

// ---- Comprobantes de transferencia (el valor que el cajero va anotando en su turno) ----
async function agregarComprobante(turno_id, valor) {
  const [resultado] = await conection.query(
    "INSERT INTO comprobantes (turno_id, valor) VALUES (?, ?)",
    [turno_id, valor],
  );
  return resultado.insertId;
}

async function getComprobantes(turno_id) {
  const [filas] = await conection.query(
    "SELECT id, valor, creado_en FROM comprobantes WHERE turno_id = ? ORDER BY id",
    [turno_id],
  );
  return filas;
}

// false si ese comprobante no existe o no es de ese turno
async function borrarComprobante(turno_id, id) {
  const [resultado] = await conection.query(
    "DELETE FROM comprobantes WHERE id = ? AND turno_id = ?",
    [id, turno_id],
  );
  return resultado.affectedRows === 1;
}

// ---- Gastos del turno (imprevistos: dinero que sale de la caja o se paga con otro método) ----
// turno_id null = gasto sin turno: compra de inventario que no salió de la caja (no cambia ningún cuadre)
async function agregarGasto(turno_id, { motivo, valor, metodo_pago, categoria_id = null, registrado_por }) {
  const [resultado] = await conection.query(
    `INSERT INTO gastos (turno_id, motivo, valor, metodo_pago, categoria_id, registrado_por)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [turno_id, motivo, valor, metodo_pago, categoria_id, registrado_por],
  );
  return resultado.insertId;
}

async function getGastos(turno_id) {
  const [filas] = await conection.query(
    `SELECT g.id, g.motivo, g.valor, g.metodo_pago, g.categoria_id, c.nombre AS categoria,
            g.registrado_por, g.creado_en
     FROM gastos g
     LEFT JOIN categorias_gasto c ON c.id = g.categoria_id
     WHERE g.turno_id = ? ORDER BY g.id`,
    [turno_id],
  );
  return filas;
}

// Una categoría activa por su nombre (null si no existe o está desactivada)
async function getCategoriaActivaPorNombre(nombre) {
  const [filas] = await conection.query(
    "SELECT id, nombre, activa FROM categorias_gasto WHERE nombre = ? AND activa = 1",
    [nombre],
  );
  return filas[0] || null;
}

// Quita un gasto sin turno (los de un turno se quitan desde ese turno). false si no existe o es de un turno.
async function borrarGastoSinTurno(id) {
  const [resultado] = await conection.query("DELETE FROM gastos WHERE id = ? AND turno_id IS NULL", [id]);
  return resultado.affectedRows === 1;
}

// Quita el gasto que dejó una compra de inventario que se anuló (lo pide inventario). Solo borra gastos
// que nacieron de una compra de inventario. Si el gasto era de un turno que ya cerró, solo se borra el
// gasto: la foto del cierre (los totales guardados) no se toca. Devuelve null si no existe, o
// { turno_id, turno_cerrado } si lo quitó.
async function borrarGastoDeCompra(id) {
  const [filas] = await conection.query(
    `SELECT g.id, g.turno_id, t.estado
       FROM gastos g LEFT JOIN turnos t ON t.id = g.turno_id
      WHERE g.id = ? AND g.motivo LIKE 'Compra de inventario:%'`,
    [id],
  );
  if (filas.length === 0) return null;
  const [resultado] = await conection.query("DELETE FROM gastos WHERE id = ?", [id]);
  if (resultado.affectedRows !== 1) return null;
  const f = filas[0];
  return { turno_id: f.turno_id === null ? null : Number(f.turno_id), turno_cerrado: f.estado === "CERRADO" };
}

// false si ese gasto no existe o no es de ese turno
async function borrarGasto(turno_id, id) {
  const [resultado] = await conection.query(
    "DELETE FROM gastos WHERE id = ? AND turno_id = ?",
    [id, turno_id],
  );
  return resultado.affectedRows === 1;
}

// ---- Retiros e ingresos de efectivo del turno (no son gastos: solo mueven el efectivo de la caja) ----
async function agregarMovimientoEfectivo(turno_id, { tipo, motivo, valor, registrado_por }) {
  const [resultado] = await conection.query(
    `INSERT INTO movimientos_efectivo (turno_id, tipo, motivo, valor, registrado_por) VALUES (?, ?, ?, ?, ?)`,
    [turno_id, tipo, motivo, valor, registrado_por],
  );
  return resultado.insertId;
}

async function getMovimientosEfectivo(turno_id) {
  const [filas] = await conection.query(
    `SELECT id, tipo, motivo, valor, registrado_por, creado_en
     FROM movimientos_efectivo WHERE turno_id = ? ORDER BY id`,
    [turno_id],
  );
  return filas;
}

// false si ese movimiento no existe o no es de ese turno
async function borrarMovimientoEfectivo(turno_id, id) {
  const [resultado] = await conection.query("DELETE FROM movimientos_efectivo WHERE id = ? AND turno_id = ?", [id, turno_id]);
  return resultado.affectedRows === 1;
}

// ---- Borrador del cierre: lo que el cajero lleva diligenciado, guardado en el servidor ----
async function getBorrador(turno_id) {
  const [filas] = await conection.query(
    "SELECT borrador_cierre, borrador_actualizado_en FROM turnos WHERE id = ?",
    [turno_id],
  );
  const fila = filas[0];
  if (!fila || fila.borrador_cierre === null || fila.borrador_cierre === undefined) return null;
  const datos =
    typeof fila.borrador_cierre === "string" ? JSON.parse(fila.borrador_cierre) : fila.borrador_cierre;
  return { datos, actualizado_en: fila.borrador_actualizado_en };
}

// Solo guarda mientras el turno sigue abierto (un turno cerrado no se vuelve a tocar)
async function guardarBorrador(turno_id, datos) {
  const [resultado] = await conection.query(
    `UPDATE turnos SET borrador_cierre = ?, borrador_actualizado_en = CURRENT_TIMESTAMP
     WHERE id = ? AND estado = 'ABIERTO'`,
    [JSON.stringify(datos), turno_id],
  );
  return resultado.affectedRows === 1;
}

async function borrarBorrador(turno_id) {
  await conection.query(
    `UPDATE turnos SET borrador_cierre = NULL, borrador_actualizado_en = NULL
     WHERE id = ? AND estado = 'ABIERTO'`,
    [turno_id],
  );
}

// ---- Categorías de gasto (las administra el ADMIN; nunca se borran, solo se desactivan) ----
async function listarCategorias(todas = false) {
  const [filas] = await conection.query(
    `SELECT id, nombre, activa FROM categorias_gasto ${todas ? "" : "WHERE activa = 1"} ORDER BY id`,
  );
  return filas;
}

async function getCategoria(id) {
  const [filas] = await conection.query("SELECT id, nombre, activa FROM categorias_gasto WHERE id = ?", [id]);
  return filas[0] || null;
}

// Si el nombre ya existe pero estaba desactivada, la vuelve a activar en lugar de repetirla
async function crearCategoria(nombre) {
  try {
    const [resultado] = await conection.query("INSERT INTO categorias_gasto (nombre) VALUES (?)", [nombre]);
    return { id: resultado.insertId, reactivada: false };
  } catch (error) {
    if (!esDuplicado(error)) throw error;
    const [filas] = await conection.query("SELECT id, activa FROM categorias_gasto WHERE nombre = ?", [nombre]);
    if (filas[0] && !filas[0].activa) {
      await conection.query("UPDATE categorias_gasto SET activa = 1 WHERE id = ?", [filas[0].id]);
      return { id: Number(filas[0].id), reactivada: true };
    }
    throw new GastoError(409, "Ya existe una categoría con ese nombre");
  }
}

// cambios: { nombre?, activa? }. null si la categoría no existe.
async function actualizarCategoria(id, cambios) {
  const sets = [];
  const valores = [];
  if (cambios.nombre !== undefined) {
    sets.push("nombre = ?");
    valores.push(cambios.nombre);
  }
  if (cambios.activa !== undefined) {
    sets.push("activa = ?");
    valores.push(cambios.activa ? 1 : 0);
  }
  if (sets.length === 0 || !(await getCategoria(id))) return getCategoria(id);
  try {
    await conection.query(`UPDATE categorias_gasto SET ${sets.join(", ")} WHERE id = ?`, [...valores, id]);
  } catch (error) {
    if (esDuplicado(error)) throw new GastoError(409, "Ya existe una categoría con ese nombre");
    throw error;
  }
  return getCategoria(id);
}

// ---- Gastos fijos (arriendo, nómina, servicios): los define el ADMIN, no tocan la caja ----
const COLUMNAS_FIJO = `f.id, f.nombre, f.categoria_id, c.nombre AS categoria, f.valor, f.periodicidad,
  DATE_FORMAT(f.desde, '%Y-%m-%d') AS desde, DATE_FORMAT(f.hasta, '%Y-%m-%d') AS hasta, f.creado_por`;

async function listarFijos() {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS_FIJO}
     FROM gastos_fijos f LEFT JOIN categorias_gasto c ON c.id = f.categoria_id
     ORDER BY (f.hasta IS NULL) DESC, f.nombre, f.desde`,
  );
  return filas;
}

async function getFijo(id) {
  const [filas] = await conection.query(
    `SELECT ${COLUMNAS_FIJO}
     FROM gastos_fijos f LEFT JOIN categorias_gasto c ON c.id = f.categoria_id
     WHERE f.id = ?`,
    [id],
  );
  return filas[0] || null;
}

async function crearFijo({ nombre, categoria_id = null, valor, periodicidad, desde, creado_por }) {
  const [resultado] = await conection.query(
    `INSERT INTO gastos_fijos (nombre, categoria_id, valor, periodicidad, desde, creado_por)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [nombre, categoria_id, valor, periodicidad, desde, creado_por],
  );
  return resultado.insertId;
}

// cambios: { nombre?, categoria_id? } (categoria_id null la quita). null si no existe.
async function actualizarFijo(id, cambios) {
  const sets = [];
  const valores = [];
  if (cambios.nombre !== undefined) {
    sets.push("nombre = ?");
    valores.push(cambios.nombre);
  }
  if (cambios.categoria_id !== undefined) {
    sets.push("categoria_id = ?");
    valores.push(cambios.categoria_id);
  }
  if (sets.length > 0) {
    await conection.query(`UPDATE gastos_fijos SET ${sets.join(", ")} WHERE id = ?`, [...valores, id]);
  }
  return getFijo(id);
}

// Cambia el valor DESDE una fecha sin reescribir el pasado: el gasto actual termina el día anterior y
// nace otro igual con el valor nuevo. Si la fecha no es posterior al inicio del gasto, solo se corrige
// el valor (todavía no había aplicado nada con el valor viejo). Devuelve el gasto vigente con el valor
// nuevo, o null si no existe.
async function cambiarValorFijo(id, valor, desde) {
  const conexion = await conection.getConnection();
  try {
    await conexion.beginTransaction();
    const [filas] = await conexion.query(
      `SELECT id, nombre, categoria_id, periodicidad, valor,
              DATE_FORMAT(desde, '%Y-%m-%d') AS desde, DATE_FORMAT(hasta, '%Y-%m-%d') AS hasta
       FROM gastos_fijos WHERE id = ? FOR UPDATE`,
      [id],
    );
    const fijo = filas[0];
    if (!fijo) {
      await conexion.rollback();
      return null;
    }
    if (fijo.hasta !== null && fijo.hasta < desde) {
      throw new GastoError(409, "Ese gasto ya terminó antes de esa fecha");
    }

    let idVigente = Number(fijo.id);
    if (desde <= fijo.desde) {
      await conexion.query("UPDATE gastos_fijos SET valor = ? WHERE id = ?", [valor, id]);
    } else {
      // Primero nace el nuevo (hereda el fin que tuviera el viejo) y después el viejo termina el día anterior
      const [nuevo] = await conexion.query(
        `INSERT INTO gastos_fijos (nombre, categoria_id, valor, periodicidad, desde, hasta, creado_por)
         SELECT nombre, categoria_id, ?, periodicidad, ?, hasta, creado_por FROM gastos_fijos WHERE id = ?`,
        [valor, desde, id],
      );
      idVigente = nuevo.insertId;
      await conexion.query("UPDATE gastos_fijos SET hasta = ? WHERE id = ?", [sumarDias(desde, -1), id]);
    }
    await conexion.commit();
    return getFijo(idVigente);
  } catch (error) {
    try {
      await conexion.rollback();
    } catch {
      /* la conexión ya estaba cerrada */
    }
    throw error;
  } finally {
    conexion.release();
  }
}

// El gasto aplica hasta esa fecha (inclusive). null si no existe.
async function terminarFijo(id, hasta) {
  await conection.query("UPDATE gastos_fijos SET hasta = ? WHERE id = ?", [hasta, id]);
  return getFijo(id);
}

async function borrarFijo(id) {
  const [resultado] = await conection.query("DELETE FROM gastos_fijos WHERE id = ?", [id]);
  return resultado.affectedRows === 1;
}

// ---- Estadísticas: gastos variables (los del turno) + fijos repartidos por día ----
const ENTRE_FECHAS = "g.creado_en >= ? AND g.creado_en < DATE_ADD(?, INTERVAL 1 DAY)";

async function periodoDeGastos(desde, hasta, categorias) {
  const [filasCategoria] = await conection.query(
    `SELECT g.categoria_id, COALESCE(SUM(g.valor), 0) AS total, COUNT(*) AS cantidad
     FROM gastos g WHERE ${ENTRE_FECHAS} GROUP BY g.categoria_id`,
    [desde, hasta],
  );
  const [filasDia] = await conection.query(
    `SELECT DATE_FORMAT(g.creado_en, '%Y-%m-%d') AS fecha, COALESCE(SUM(g.valor), 0) AS total
     FROM gastos g WHERE ${ENTRE_FECHAS} GROUP BY DATE_FORMAT(g.creado_en, '%Y-%m-%d')`,
    [desde, hasta],
  );
  const [fijos] = await conection.query(
    `SELECT f.id, f.nombre, f.categoria_id, f.valor, f.periodicidad,
            DATE_FORMAT(f.desde, '%Y-%m-%d') AS desde, DATE_FORMAT(f.hasta, '%Y-%m-%d') AS hasta
     FROM gastos_fijos f WHERE f.desde <= ? AND (f.hasta IS NULL OR f.hasta >= ?)`,
    [hasta, desde],
  );
  return armarPeriodo({ desde, hasta, filasCategoria, filasDia, fijos, categorias });
}

// Resumen del rango y, para comparar, el mismo cálculo del periodo anterior de igual largo
async function resumenDeGastos(desde, hasta) {
  const categorias = await listarCategorias(true);
  const anterior = periodoAnterior(desde, hasta);
  const actual = await periodoDeGastos(desde, hasta, categorias);
  const previo = await periodoDeGastos(anterior.desde, anterior.hasta, categorias);
  return conAnterior(actual, previo);
}

// Los gastos del turno anotados en el rango (los más recientes primero)
async function getGastosDelRango(desde, hasta, limite = 200) {
  const [filas] = await conection.query(
    `SELECT g.id, g.turno_id, g.motivo, g.valor, g.metodo_pago, g.categoria_id, c.nombre AS categoria,
            g.registrado_por, g.creado_en
     FROM gastos g LEFT JOIN categorias_gasto c ON c.id = g.categoria_id
     WHERE ${ENTRE_FECHAS} ORDER BY g.id DESC LIMIT ?`,
    [desde, hasta, limite],
  );
  return filas;
}

module.exports = {
  contarTurnosAbiertos,
  listarCategorias,
  getCategoria,
  crearCategoria,
  actualizarCategoria,
  listarFijos,
  getFijo,
  crearFijo,
  actualizarFijo,
  cambiarValorFijo,
  terminarFijo,
  borrarFijo,
  resumenDeGastos,
  getGastosDelRango,
  GastoError,
  agregarGasto,
  getGastos,
  borrarGasto,
  borrarGastoSinTurno,
  borrarGastoDeCompra,
  agregarMovimientoEfectivo,
  getMovimientosEfectivo,
  borrarMovimientoEfectivo,
  getCategoriaActivaPorNombre,
  getBorrador,
  guardarBorrador,
  borrarBorrador,
  getFechaHoy,
  getTurnoAbierto,
  getTurnoById,
  getUltimoCierre,
  agregarComprobante,
  getComprobantes,
  borrarComprobante,
  abrirTurno,
  getTurnosDeUsuario,
  listarTurnos,
  cerrarTurno,
  TurnoAbiertoError,
};
