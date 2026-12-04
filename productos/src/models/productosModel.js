const mysql = require("mysql2/promise");
require("dotenv").config();

const conection = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

async function getProductos() {
  const result = await conection.query("SELECT * FROM productos");
  return result[0];
}

async function getProductoById(id) {
  const result = await conection.query("SELECT * FROM productos WHERE id = ?", [
    id,
  ]);
  return result[0];
}

async function getProductosByCategoria(categoria) {
  const result = await conection.query(
    "SELECT * FROM productos WHERE categoria = ?",
    [categoria],
  );
  return result[0];
}

// datos: { nombre, precio, categoria, descripcion?, imagen?, disponible? } ya validados
async function createProducto(datos) {
  const result = await conection.query(
    `INSERT INTO productos (nombre, descripcion, precio, imagen, categoria, disponible)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.nombre,
      datos.descripcion ?? null,
      datos.precio,
      datos.imagen ?? null,
      datos.categoria,
      datos.disponible ?? 1,
    ],
  );
  return result[0];
}

// datos: solo los campos que se quieren cambiar, ya validados
async function updateProducto(id, datos) {
  const columnas = [
    "nombre",
    "descripcion",
    "precio",
    "imagen",
    "categoria",
    "disponible",
  ];
  const campos = [];
  const valores = [];

  for (const columna of columnas) {
    if (datos[columna] !== undefined) {
      campos.push(`${columna} = ?`);
      valores.push(datos[columna]);
    }
  }

  if (campos.length === 0) {
    throw new Error("No hay campos para actualizar");
  }

  valores.push(id);

  const result = await conection.query(
    `UPDATE productos SET ${campos.join(", ")} WHERE id = ?`,
    valores,
  );

  return result[0];
}

async function deleteProducto(id) {
  const result = await conection.query("DELETE FROM productos WHERE id = ?", [
    id,
  ]);
  return result[0];
}

module.exports = {
  getProductos,
  getProductoById,
  createProducto,
  updateProducto,
  deleteProducto,
  getProductosByCategoria,
};
