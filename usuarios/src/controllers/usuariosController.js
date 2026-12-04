const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const { firmar } = require('../utils/jwt');
const usuariosModel = require('../models/usuariosModel');
const { requireRol } = require('../middlewares/auth');

// Administrar usuarios (ver, crear, editar, eliminar) es solo de ADMIN.
// El login es la unica ruta que cualquiera puede usar.
const soloAdmin = requireRol('ADMIN');
router.use('/usuarios', (req, res, next) => {
    if (req.method === 'POST' && req.path === '/login') return next();
    return soloAdmin(req, res, next);
});

// Reglas de validación compartidas por POST y PATCH (una sola fuente de verdad)
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REGEX_PASSWORD = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;
const MENSAJE_PASSWORD = 'La contraseña debe tener mínimo 8 caracteres, una mayúscula, una minúscula, un número y un carácter especial.';
const ROLES_VALIDOS = ['ADMIN', 'CAJERO'];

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

        const result = await usuariosModel.updateUsuario(id, nombre, apellido, correo, telefono, passwordHash, rol);
        if (result.affectedRows === 0) {
            return res.status(404).json({
                error: 'Usuario no encontrado'
            });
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

        var result = await usuariosModel.deleteUsuario(id);
        if (result.affectedRows === 0) {
            return res.status(404).json({
                error: 'Usuario no encontrado'
            });
        }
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
        const { correo, password } = req.body;

        // 1. Validar que envíen ambos datos
        if (!correo || !password) {
            return res.status(400).json({
                error: 'El correo y la contraseña son obligatorios'
            });
        }

        // 2. Buscar al usuario por su correo
        const usuarios = await usuariosModel.getUsuarioByCorreo(correo);
        
        if (usuarios.length === 0) {
            // Usamos un mensaje genérico por seguridad (no confirmar si el correo existe o no)
            return res.status(401).json({
                error: 'Credenciales inválidas'
            });
        }

        const usuario = usuarios[0];

        // 3. Comparar la contraseña ingresada con el hash guardado en la BD
        const passwordValida = await bcrypt.compare(password, usuario.password);

        if (!passwordValida) {
            return res.status(401).json({
                error: 'Credenciales inválidas'
            });
        }

        // 4. Por seguridad, eliminamos la contraseña del objeto antes de enviarlo al frontend
        delete usuario.password;

        // 5. Generamos el token que el frontend enviará en cada petición
        const token = firmar({
            sub: usuario.id,
            nombre: usuario.nombre,
            correo: usuario.correo,
            rol: usuario.rol
        });

        // 6. Retornamos los datos del usuario logueado junto con el token
        res.status(200).json({ ...usuario, token });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al iniciar sesión'
        });
    }
});

module.exports = router;