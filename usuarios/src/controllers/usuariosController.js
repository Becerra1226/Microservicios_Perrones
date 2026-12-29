const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { firmar, duracionEnSegundos } = require('../utils/jwt');
const usuariosModel = require('../models/usuariosModel');
const sesionesModel = require('../models/sesionesModel');
const intentosModel = require('../models/intentosModel');
const alertas = require('../utils/alertas');
const { requireRol } = require('../middlewares/auth');
const { auditar } = require('../utils/auditar');

// Administrar usuarios (ver, crear, editar, eliminar) es solo de ADMIN.
// El login (publico), renovar y cerrar sesion (cualquier usuario con sesion) son las unicas rutas
// que no exigen ser ADMIN.
const soloAdmin = requireRol('ADMIN');
const RUTAS_PARA_TODOS = ['/login', '/renovar', '/logout'];
router.use('/usuarios', (req, res, next) => {
    if (req.method === 'POST' && RUTAS_PARA_TODOS.includes(req.path)) return next();
    return soloAdmin(req, res, next);
});

// --- Sesiones y bloqueo del inicio de sesion (se leen al usarse, asi se pueden cambiar en el .env) ---
const numeroPositivo = (valor, porDefecto) => (Number(valor) > 0 ? Number(valor) : porDefecto);
const maxIntentos = () => numeroPositivo(process.env.LOGIN_MAX_INTENTOS, 5);
const minutosDeBloqueo = () => numeroPositivo(process.env.LOGIN_BLOQUEO_MINUTOS, 30);
// Tope de una sesion (JWT_EXPIRES_IN, 12h = una jornada) y vida de cada token (TOKEN_DURACION, 15m)
const duracionDeSesion = () => duracionEnSegundos(process.env.JWT_EXPIRES_IN || '12h');
const duracionDeToken = () => duracionEnSegundos(process.env.TOKEN_DURACION || '15m');

// El bloqueo se lleva por correo escrito (exista o no), sin distinguir mayusculas
const claveDeCorreo = (correo) => String(correo).trim().toLowerCase().slice(0, 150);

// Para comparar una clave aunque el correo no exista: tarda lo mismo y no delata que correos son reales
const HASH_FALSO = bcrypt.hashSync(crypto.randomUUID(), 10);

function respuestaBloqueado(res, segundos) {
    const minutos = Math.max(1, Math.ceil(segundos / 60));
    res.set('Retry-After', String(segundos));
    return res.status(429).json({
        error: `Demasiados intentos fallidos. Por seguridad la cuenta está bloqueada, intenta de nuevo en ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`,
        restante_segundos: segundos
    });
}

// Reglas de validación compartidas por POST y PATCH (una sola fuente de verdad)
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REGEX_PASSWORD = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;
const MENSAJE_PASSWORD = 'La contraseña debe tener mínimo 8 caracteres, una mayúscula, una minúscula, un número y un carácter especial.';
const ROLES_VALIDOS = ['ADMIN', 'CAJERO', 'MESERO'];

//=======================================
// obtener todos los usuarios
//=======================================

router.get('/usuarios', async (req, res) => {

    try {
        var result = await usuariosModel.getUsuarios();
        res.json(result);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al obtener usuarios'
        });
    }
});

//=======================================
// obtener usuario por id
//=======================================

router.get('/usuarios/:id', async (req, res) => {

    try {
        const id = req.params.id;
        var result = await usuariosModel.getUsuarioById(id);

        if (!result || result.length === 0) {
            res.status(404).json({
                error: 'Usuario no encontrado'
            });
        } else {
            res.json(result);
        }
    }
    catch (error) {

        console.error(error);
        res.status(500).json({
            error: 'Error al obtener usuario'
        });
    }
});

//=======================================
// crear usuario
//=======================================

router.post('/usuarios', async (req, res) => {
    try {
        const { nombre, apellido, correo, telefono, password, rol } = req.body;

        if (!nombre || !apellido || !correo || !telefono || !password || !rol) {
            return res.status(400).json({
                error: 'Faltan datos obligatorios'
            });
        }

        // Validar formato del correo
        if (!REGEX_CORREO.test(correo)) {
            return res.status(400).json({
                error: 'Correo electrónico inválido'
            });
        }

        // Validar que el correo no exista
        const usuarioExistente = await usuariosModel.getUsuarioByCorreo(correo);
        if (usuarioExistente.length > 0) {
            return res.status(400).json({
                error: 'El correo ya está registrado'
            });
        }

        // Validar contraseña
        if (!REGEX_PASSWORD.test(password)) {
            return res.status(400).json({
                error: MENSAJE_PASSWORD
            });
        }

        // Validar rol
        if (!ROLES_VALIDOS.includes(rol)) {
            return res.status(400).json({
                error: 'Rol inválido'
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const result = await usuariosModel.createUsuario(
            nombre,
            apellido,
            correo,
            telefono,
            passwordHash,
            rol
        );

        auditar(req, {
            accion: 'USUARIO_CREADO',
            entidad: 'usuario',
            entidad_id: result?.id ?? result?.insertId,
            detalle: `${nombre} ${apellido} (${correo}) con rol ${rol}`
        });

        res.status(201).json(result);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al crear usuario'
        });
    }
});

//=======================================
// editar usuario
//=======================================

router.patch('/usuarios/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const { nombre, apellido, correo, telefono, password, rol } = req.body || {};

        // Debe llegar al menos un campo; si no, el UPDATE quedaría sin SET y fallaría en MySQL
        const camposRecibidos = [nombre, apellido, correo, telefono, password, rol];
        if (camposRecibidos.every(campo => campo === undefined)) {
            return res.status(400).json({
                error: 'Debe enviar al menos un campo para actualizar'
            });
        }

        // Los datos obligatorios no se pueden dejar vacíos (igual que en POST)
        for (const [campo, valor] of [['nombre', nombre], ['apellido', apellido], ['telefono', telefono]]) {
            if (valor !== undefined && (typeof valor !== 'string' || valor.trim() === '')) {
                return res.status(400).json({
                    error: `El campo ${campo} no puede estar vacío`
                });
            }
        }

        // Rol: solo se valida si viene, contra los roles reales de la base de datos
        if (rol !== undefined && !ROLES_VALIDOS.includes(rol)) {
            return res.status(400).json({
                error: 'Rol inválido'
            });
        }

        // Nadie se quita el rol de administrador a sí mismo: así siempre queda al menos uno
        if (rol !== undefined && rol !== 'ADMIN' && String(req.usuario.sub) === String(id)) {
            return res.status(400).json({
                error: 'No puedes quitarte el rol de administrador a ti mismo'
            });
        }

        // Correo: solo se valida si viene (antes se exigía siempre)
        if (correo !== undefined) {
            if (!REGEX_CORREO.test(correo)) {
                return res.status(400).json({
                    error: 'Correo electrónico inválido'
                });
            }

            const usuarioExistente = await usuariosModel.getUsuarioByCorreo(correo);
            if (usuarioExistente.length > 0 && usuarioExistente[0].id != id) {
                return res.status(400).json({
                    error: 'El correo ya está registrado'
                });
            }
        }

        // Contraseña: se valida con la misma regla que POST y se guarda CIFRADA
        let passwordHash;
        if (password !== undefined) {
            if (!REGEX_PASSWORD.test(password)) {
                return res.status(400).json({
                    error: MENSAJE_PASSWORD
                });
            }
            passwordHash = await bcrypt.hash(password, 10);
        }

        // Lo de antes, para dejar anotado un cambio de rol
        const previo = await usuariosModel.getUsuarioById(id);
        const result = await usuariosModel.updateUsuario(id, nombre, apellido, correo, telefono, passwordHash, rol);
        if (result.affectedRows === 0) {
            return res.status(404).json({
                error: 'Usuario no encontrado'
            });
        }

        const cambios = [];
        if (rol !== undefined) {
            cambios.push(previo?.[0]?.rol && previo[0].rol !== rol ? `rol ${previo[0].rol} → ${rol}` : 'rol');
        }
        if (passwordHash !== undefined) cambios.push('contraseña (se cerraron sus sesiones)');
        for (const [campo, valor] of [['nombre', nombre], ['apellido', apellido], ['correo', correo], ['teléfono', telefono]]) {
            if (valor !== undefined) cambios.push(campo);
        }
        auditar(req, {
            accion: 'USUARIO_EDITADO',
            entidad: 'usuario',
            entidad_id: id,
            detalle: `${previo?.[0]?.correo ?? `Usuario ${id}`}: ${cambios.join(', ')}`
        });

        // Cambiar la contraseña cierra todas las sesiones de ese usuario (menos la de quien hace el
        // cambio, si se la cambia a si mismo) y le quita el bloqueo si lo tenia
        if (passwordHash !== undefined) {
            const exceptoSid = String(req.usuario.sub) === String(id) ? req.usuario.sid : null;
            await sesionesModel.revocarSesionesDeUsuario(id, exceptoSid);
            const actual = await usuariosModel.getUsuarioById(id);
            if (actual && actual.length > 0) {
                await intentosModel.limpiar(claveDeCorreo(actual[0].correo));
            }
        }

        res.json({ mensaje: 'Usuario actualizado correctamente' });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al actualizar usuario'
        });
    }
});

//=======================================
// eliminar usuario
//=======================================

router.delete('/usuarios/:id', async (req, res) => {
    try {
        const id = req.params.id;

        // Nadie se elimina a sí mismo: así siempre queda al menos un administrador
        if (String(req.usuario.sub) === String(id)) {
            return res.status(400).json({
                error: 'No puedes eliminar tu propio usuario'
            });
        }

        const previo = await usuariosModel.getUsuarioById(id);
        var result = await usuariosModel.deleteUsuario(id);
        if (result.affectedRows === 0) {
            return res.status(404).json({
                error: 'Usuario no encontrado'
            });
        }
        auditar(req, {
            accion: 'USUARIO_ELIMINADO',
            entidad: 'usuario',
            entidad_id: id,
            detalle: previo?.[0] ? `${previo[0].nombre} ${previo[0].apellido} (${previo[0].correo}), rol ${previo[0].rol}` : null
        });
        res.json({ mensaje: 'Usuario eliminado correctamente' });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al eliminar usuario'
        });
    }
});

//=======================================
// iniciar sesión (login)
//=======================================

router.post('/usuarios/login', async (req, res) => {
    try {
        const { correo, password } = req.body || {};

        // 1. Validar que envíen ambos datos
        if (!correo || !password || typeof correo !== 'string' || typeof password !== 'string') {
            return res.status(400).json({
                error: 'El correo y la contraseña son obligatorios'
            });
        }

        const clave = claveDeCorreo(correo);
        const ip = req.ip;

        // 2. Si el correo está bloqueado por intentos fallidos, ni se mira la contraseña
        //    (así quien adivina no sabe si acertó) y se dice cuánto falta
        const estado = await intentosModel.estadoBloqueo(clave);
        if (estado.bloqueado) {
            return respuestaBloqueado(res, estado.restante_segundos);
        }

        // 3. Buscar al usuario y comparar la contraseña con el hash guardado. Si el correo no
        //    existe se compara igual contra un hash falso: mismo tiempo y mismo mensaje.
        const usuarios = await usuariosModel.getUsuarioByCorreo(correo);
        const usuario = usuarios[0];
        const passwordValida = await bcrypt.compare(password, usuario ? usuario.password : HASH_FALSO);

        if (!usuario || !passwordValida) {
            const minutos = minutosDeBloqueo();
            const fallo = await intentosModel.registrarFallo(clave, ip, { max: maxIntentos(), minutos });

            if (fallo.nuevoBloqueo) {
                console.warn(`[SEGURIDAD] Cuenta bloqueada ${minutos} min por ${fallo.fallidos} intentos fallidos: ${clave} (desde ${ip}; ${usuario ? 'usuario real' : 'correo que no existe'})`);
                // Sin esperar: un correo lento no debe demorar la respuesta de quien intenta entrar
                if (usuario) {
                    auditar(req, {
                        accion: 'CUENTA_BLOQUEADA',
                        entidad: 'usuario',
                        entidad_id: usuario.id,
                        detalle: `${fallo.fallidos} intentos fallidos desde ${ip}. Bloqueada ${minutos} min`,
                        usuario: { id: usuario.id, nombre: usuario.nombre, rol: usuario.rol }
                    });
                }
                alertas.avisarBloqueo({
                    correo: clave,
                    existe: Boolean(usuario),
                    fallidos: fallo.fallidos,
                    minutos,
                    hasta: new Date(Date.now() + fallo.restante_segundos * 1000),
                    ip
                });
            }

            if (fallo.bloqueado) {
                return respuestaBloqueado(res, fallo.restante_segundos);
            }

            // Mensaje genérico por seguridad (no confirmar si el correo existe o no)
            return res.status(401).json({
                error: 'Credenciales inválidas'
            });
        }

        // 4. Entró bien: se olvidan los fallos anteriores y se abre una sesión
        await intentosModel.limpiar(clave);
        const duracionSesion = duracionDeSesion();
        const sid = await sesionesModel.crearSesion({
            usuario_id: usuario.id,
            ip,
            duracionSegundos: duracionSesion
        });

        // Por seguridad, eliminamos la contraseña del objeto antes de enviarlo al frontend
        delete usuario.password;

        auditar(req, {
            accion: 'SESION_INICIADA',
            entidad: 'usuario',
            entidad_id: usuario.id,
            detalle: `Desde ${ip}`,
            usuario: { id: usuario.id, nombre: usuario.nombre, rol: usuario.rol }
        });

        // 5. El token dura poco; la pantalla lo renueva mientras la sesión siga activa
        const token = firmar({
            sub: usuario.id,
            nombre: usuario.nombre,
            correo: usuario.correo,
            rol: usuario.rol,
            sid
        }, `${Math.min(duracionDeToken(), duracionSesion)}s`);

        // Limpieza de registros viejos, sin esperar y sin que un error afecte el login
        sesionesModel.limpiarSesionesViejas().catch(() => {});
        intentosModel.limpiarViejos().catch(() => {});

        // 6. Retornamos los datos del usuario logueado junto con el token
        res.status(200).json({ ...usuario, token });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al iniciar sesión'
        });
    }
});

//=======================================
// renovar el token (mientras la sesión siga activa)
// Vuelve a leer al usuario: si se borró, cerró sesión o se pasó del tope de la sesión, no hay
// renovación. Si le cambiaron el rol o el nombre, el token nuevo ya lo trae.
//=======================================

router.post('/usuarios/renovar', async (req, res) => {
    try {
        const sesion = await sesionesModel.getSesionActiva(req.usuario.sid);

        if (!sesion || String(sesion.usuario_id) !== String(req.usuario.sub)) {
            return res.status(401).json({
                error: 'Tu sesión terminó, inicia sesión de nuevo'
            });
        }

        // Nunca más allá de lo que le queda a la sesión
        const segundos = Math.min(duracionDeToken(), Number(sesion.restante_segundos));
        if (!(segundos > 0)) {
            return res.status(401).json({
                error: 'Tu sesión terminó, inicia sesión de nuevo'
            });
        }

        await sesionesModel.marcarRenovacion(sesion.id);

        const token = firmar({
            sub: Number(sesion.usuario_id),
            nombre: sesion.nombre,
            correo: sesion.correo,
            rol: sesion.rol,
            sid: sesion.id
        }, `${segundos}s`);

        res.json({ token, nombre: sesion.nombre, correo: sesion.correo, rol: sesion.rol });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al renovar la sesión'
        });
    }
});

//=======================================
// cerrar sesión: esa sesión ya no se puede renovar
//=======================================

router.post('/usuarios/logout', async (req, res) => {
    try {
        await sesionesModel.revocarSesion(req.usuario.sid);
        res.json({ mensaje: 'Sesión cerrada' });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al cerrar la sesión'
        });
    }
});

//=======================================
// desbloquear a un usuario bloqueado por intentos fallidos (solo ADMIN)
//=======================================

router.post('/usuarios/:id/desbloquear', async (req, res) => {
    try {
        const usuario = await usuariosModel.getUsuarioById(req.params.id);
        if (!usuario || usuario.length === 0) {
            return res.status(404).json({
                error: 'Usuario no encontrado'
            });
        }

        await intentosModel.limpiar(claveDeCorreo(usuario[0].correo));
        auditar(req, {
            accion: 'USUARIO_DESBLOQUEADO',
            entidad: 'usuario',
            entidad_id: req.params.id,
            detalle: usuario[0].correo
        });
        res.json({ mensaje: 'Usuario desbloqueado' });
    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al desbloquear al usuario'
        });
    }
});

module.exports = router;