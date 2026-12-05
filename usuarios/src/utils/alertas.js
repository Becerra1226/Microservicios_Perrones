// Aviso por correo cuando una cuenta se bloquea por intentos fallidos de contraseña.
//
// Es un extra: el bloqueo funciona igual sin correo. Si falta la configuración (SMTP_HOST,
// ALERTA_CORREO...) o la librería nodemailer no está instalada, no se envía nada y se deja el
// aviso en el registro del servicio. Nunca lanza errores: un correo que no sale no puede
// impedir que alguien inicie sesión o que se bloquee a un atacante.

// Hasta aquí se pueden mandar avisos seguidos; lo que llegue antes se cuenta y se menciona en el siguiente
const SEGUNDOS_ENTRE_AVISOS = 300;

let ultimoAviso = 0;
let omitidos = 0;

function configuracion(env = process.env) {
  const destinos = String(env.ALERTA_CORREO || "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  const puerto = Number(env.SMTP_PORT) || 465;
  return {
    destinos,
    host: env.SMTP_HOST || "",
    puerto,
    usuario: env.SMTP_USER || "",
    clave: env.SMTP_PASS || "",
    // 465 es TLS directo; con 587 el servidor usa STARTTLS (secure = false)
    seguro: env.SMTP_SEGURO ? env.SMTP_SEGURO !== "false" : puerto === 465,
    remitente: env.SMTP_REMITENTE || env.SMTP_USER || "",
    segundosEntreAvisos: Number(env.ALERTA_SEGUNDOS_ENTRE_AVISOS) >= 0
      ? Number(env.ALERTA_SEGUNDOS_ENTRE_AVISOS)
      : SEGUNDOS_ENTRE_AVISOS,
  };
}

// Quita saltos de línea y caracteres raros de lo que escribió quien intentó entrar
const limpio = (texto) => String(texto ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 200);

function fechaLegible(fecha) {
  return new Date(fecha).toLocaleString("es-CO", { timeZone: "America/Bogota", hour12: false });
}

function textoDelAviso(datos, omitidosAntes) {
  const lineas = [
    "Se bloqueó una cuenta de Perrones por intentos fallidos de contraseña.",
    "",
    `Correo con el que intentaron entrar: ${limpio(datos.correo)}`,
    `Corresponde a un usuario del sistema: ${datos.existe ? "sí" : "no"}`,
    `Intentos fallidos seguidos: ${datos.fallidos}`,
    `Bloqueado por: ${datos.minutos} minutos (hasta ${fechaLegible(datos.hasta)}, hora de Colombia)`,
    `Dirección desde la que se intentó: ${limpio(datos.ip) || "desconocida"}`,
  ];
  if (omitidosAntes > 0) {
    lineas.push(`Otros bloqueos desde el aviso anterior (sin correo para no llenarte el buzón): ${omitidosAntes}`);
  }
  lineas.push(
    "",
    "Si fuiste tú (o un cajero que se equivocó), puedes desbloquearlo en Administración → Usuarios.",
    "Si no reconoces estos intentos, conviene revisar quién tiene acceso a la red del local.",
  );
  return lineas.join("\n");
}

// Crea el envío de correo real. Devuelve null si nodemailer no está instalado.
function crearTransporteReal(cfg) {
  let nodemailer;
  try {
    nodemailer = require("nodemailer");
  } catch {
    console.warn("[SEGURIDAD] nodemailer no está instalado: no se envía el correo (npm install nodemailer en usuarios)");
    return null;
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.puerto,
    secure: cfg.seguro,
    auth: cfg.usuario ? { user: cfg.usuario, pass: cfg.clave } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

// datos: { correo, existe, fallidos, minutos, hasta (Date), ip }
// Devuelve qué pasó: "enviado", "sin-configurar", "omitido" (muy seguido), "sin-libreria" o "error".
async function avisarBloqueo(datos, { env = process.env, ahora = Date.now(), crearTransporte = crearTransporteReal } = {}) {
  try {
    const cfg = configuracion(env);
    if (cfg.destinos.length === 0 || !cfg.host) return "sin-configurar";

    if (ahora - ultimoAviso < cfg.segundosEntreAvisos * 1000) {
      omitidos += 1;
      return "omitido";
    }

    const transporte = crearTransporte(cfg);
    if (!transporte) return "sin-libreria";

    const omitidosAntes = omitidos;
    await transporte.sendMail({
      from: cfg.remitente || undefined,
      to: cfg.destinos.join(", "),
      subject: "Perrones: cuenta bloqueada por intentos fallidos",
      text: textoDelAviso(datos, omitidosAntes),
    });
    ultimoAviso = ahora;
    omitidos = 0;
    return "enviado";
  } catch (error) {
    console.error("[SEGURIDAD] No se pudo enviar el aviso por correo:", error.message);
    return "error";
  }
}

// Solo para las pruebas
function reiniciar() {
  ultimoAviso = 0;
  omitidos = 0;
}

module.exports = { avisarBloqueo, configuracion, textoDelAviso, reiniciar };
