// Validación de los datos de un producto (la usan el POST y el PATCH).

const CATEGORIAS = [
  "Perros",
  "Perras",
  "Desgranados/Salchipapa",
  "Bebidas",
  "Entradas",
  "Postres",
  "Domicilios",
  "Extras",
];

const MAX_NOMBRE = 50; // varchar(50)
const MAX_DESCRIPCION = 1000;
const MAX_IMAGEN = 300; // varchar(300)
// decimal(10,2) admite hasta 99.999.999,99; en pesos enteros el tope es este
const MAX_PRECIO = 99999999;

// En Colombia no hay centavos: el precio es un número entero de pesos.
// Acepta un número entero o un texto de solo dígitos ("26000").
function aPesos(valor) {
  let n = NaN;
  if (typeof valor === "number") n = valor;
  else if (typeof valor === "string" && /^\d+$/.test(valor.trim())) {
    n = Number(valor.trim());
  }
  return Number.isSafeInteger(n) ? n : NaN;
}

function aBooleano(valor) {
  if (valor === true || valor === 1 || valor === "1" || valor === "true") return true;
  if (valor === false || valor === 0 || valor === "0" || valor === "false") return false;
  return null;
}

// cuerpo: lo que llegó en el request.
// completo = true (POST): nombre, precio y categoría son obligatorios.
// completo = false (PATCH): solo se validan los campos que llegaron.
// Devuelve { error } o { datos } con los valores ya limpios (listos para guardar).
function validarProducto(cuerpo, { completo }) {
  const c = cuerpo || {};
  const datos = {};

  if (completo || c.nombre !== undefined) {
    if (typeof c.nombre !== "string" || c.nombre.trim() === "") {
      return { error: "El nombre es obligatorio" };
    }
    if (c.nombre.trim().length > MAX_NOMBRE) {
      return { error: `El nombre no puede pasar de ${MAX_NOMBRE} caracteres` };
    }
    datos.nombre = c.nombre.trim();
  }

  if (completo || c.precio !== undefined) {
    const precio = aPesos(c.precio);
    if (!(precio > 0)) {
      return { error: "El precio debe ser un número entero de pesos mayor que cero" };
    }
    if (precio > MAX_PRECIO) {
      return { error: "El precio es demasiado alto" };
    }
    datos.precio = precio;
  }

  if (completo || c.categoria !== undefined) {
    if (!CATEGORIAS.includes(c.categoria)) {
      return { error: "Categoría inválida" };
    }
    datos.categoria = c.categoria;
  }

  if (c.descripcion !== undefined) {
    if (c.descripcion === null || c.descripcion === "") {
      datos.descripcion = null;
    } else if (typeof c.descripcion !== "string") {
      return { error: "La descripción debe ser un texto" };
    } else if (c.descripcion.length > MAX_DESCRIPCION) {
      return { error: `La descripción no puede pasar de ${MAX_DESCRIPCION} caracteres` };
    } else {
      datos.descripcion = c.descripcion.trim();
    }
  }

  if (c.imagen !== undefined) {
    if (c.imagen === null || (typeof c.imagen === "string" && c.imagen.trim() === "")) {
      datos.imagen = null;
    } else if (typeof c.imagen !== "string") {
      return { error: "La imagen debe ser un enlace" };
    } else if (c.imagen.trim().length > MAX_IMAGEN) {
      return { error: `El enlace de la imagen no puede pasar de ${MAX_IMAGEN} caracteres` };
    } else if (/^\s*(javascript|data|vbscript):/i.test(c.imagen)) {
      return { error: "El enlace de la imagen no es válido" };
    } else {
      datos.imagen = c.imagen.trim();
    }
  }

  if (c.disponible !== undefined) {
    const disponible = aBooleano(c.disponible);
    if (disponible === null) {
      return { error: "El campo disponible debe ser verdadero o falso" };
    }
    datos.disponible = disponible ? 1 : 0;
  }

  if (!completo && Object.keys(datos).length === 0) {
    return { error: "Debe enviar al menos un campo para actualizar" };
  }

  return { datos };
}

module.exports = { validarProducto, aPesos, CATEGORIAS };
