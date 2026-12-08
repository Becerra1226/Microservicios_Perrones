// Utilidad mínima de JWT (HS256) que usa solo el módulo crypto de Node: no necesita dependencias.
// Si más adelante se instala "jsonwebtoken", este archivo se puede reemplazar manteniendo
// las funciones firmar() y verificar().
const crypto = require("crypto");

const PARTE_BASE64URL = /^[A-Za-z0-9_-]+$/;

function errorToken(codigo, mensaje) {
  const error = new Error(mensaje);
  error.code = codigo;
  return error;
}

function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "JWT_SECRET no está definido o tiene menos de 32 caracteres",
    );
  }
  return secret;
}

function base64url(dato) {
  return Buffer.from(dato).toString("base64url");
}

function hmac(datos) {
  return crypto.createHmac("sha256", getSecret()).update(datos).digest();
}

// Acepta "12h", "30m", "7d", "45s" o un número de segundos
function duracionEnSegundos(valor = "12h") {
  const m = /^(\d+)\s*([smhd])?$/.exec(String(valor).trim());
  if (!m) {
    throw new Error(`JWT_EXPIRES_IN inválido: ${valor}`);
  }
  const unidades = { s: 1, m: 60, h: 3600, d: 86400 };
  return Number(m[1]) * unidades[m[2] || "s"];
}

// El token dura poco (TOKEN_DURACION, por defecto 15 minutos) y la pantalla lo renueva mientras la
// sesión siga activa; la duración total de la sesión (JWT_EXPIRES_IN, 12h) la controla el servicio usuarios.
function firmar(payload, expiresIn = process.env.TOKEN_DURACION || "15m") {
  const ahora = Math.floor(Date.now() / 1000);
  const cabecera = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const cuerpo = base64url(
    JSON.stringify({
      ...payload,
      iat: ahora,
      exp: ahora + duracionEnSegundos(expiresIn),
    }),
  );
  const firma = base64url(hmac(`${cabecera}.${cuerpo}`));
  return `${cabecera}.${cuerpo}.${firma}`;
}

// Devuelve el contenido del token o lanza un error con code TOKEN_INVALIDO / TOKEN_EXPIRADO
function verificar(token) {
  const invalido = () => errorToken("TOKEN_INVALIDO", "Token inválido");

  if (typeof token !== "string") throw invalido();

  const partes = token.split(".");
  if (partes.length !== 3 || !partes.every((p) => PARTE_BASE64URL.test(p))) {
    throw invalido();
  }
  const [cabecera, cuerpo, firma] = partes;

  let datosCabecera;
  try {
    datosCabecera = JSON.parse(
      Buffer.from(cabecera, "base64url").toString("utf8"),
    );
  } catch {
    throw invalido();
  }
  // Solo se acepta HS256: así se rechazan tokens con alg "none" u otros algoritmos
  if (!datosCabecera || datosCabecera.alg !== "HS256") throw invalido();

  const esperada = hmac(`${cabecera}.${cuerpo}`);
  const recibida = Buffer.from(firma, "base64url");
  if (
    recibida.length !== esperada.length ||
    !crypto.timingSafeEqual(recibida, esperada)
  ) {
    throw invalido();
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
  } catch {
    throw invalido();
  }
  if (!payload || typeof payload.exp !== "number") throw invalido();
  // Todo token trae el id de su sesión (los de antes de las sesiones renovables ya no sirven)
  if (typeof payload.sid !== "string" || payload.sid === "") throw invalido();

  if (payload.exp <= Math.floor(Date.now() / 1000)) {
    throw errorToken("TOKEN_EXPIRADO", "Token expirado");
  }
  return payload;
}

module.exports = { getSecret, firmar, verificar, duracionEnSegundos };
