-- Migracion 011: sesiones renovables y bloqueo del inicio de sesion (servicio usuarios).
--
--   * usuarios.sesiones: una fila por inicio de sesion, para poder renovar el token corto, cerrar
--     la sesion de verdad y dejar fuera a quien se borro o cambio de clave.
--   * usuarios.intentos_login: cuenta los intentos fallidos por correo y guarda hasta cuando esta
--     bloqueado.
--
-- Solo CREA tablas; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 4_usuarios.sql ya las trae.)
-- Los tokens emitidos antes de esta migracion dejan de servir: todos vuelven a iniciar sesion una vez.
SET NAMES utf8mb4;

USE `usuarios`;

-- Sesiones de inicio de sesion. Cada login crea una fila; el token (que dura pocos minutos) lleva su
-- `id` y la pantalla lo renueva mientras la sesion siga activa. Al renovar se vuelve a leer el usuario:
-- si se borro, se cerro la sesion, se cambio su clave o paso el tope de duracion, ya no se renueva y
-- queda fuera en pocos minutos. Borrar un usuario borra sus sesiones (ON DELETE CASCADE).
CREATE TABLE IF NOT EXISTS `sesiones` (
  `id` char(36) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `creada_en` datetime NOT NULL DEFAULT current_timestamp(),
  `expira_en` datetime NOT NULL,
  `ultima_renovacion` datetime DEFAULT NULL,
  `revocada_en` datetime DEFAULT NULL,
  `ip` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sesion_usuario` (`usuario_id`),
  CONSTRAINT `fk_sesion_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Intentos fallidos de inicio de sesion, por correo (exista o no: asi no se puede averiguar que
-- correos son reales). Despues de varios fallos seguidos el correo queda bloqueado un tiempo.
CREATE TABLE IF NOT EXISTS `intentos_login` (
  `correo` varchar(150) NOT NULL,
  `fallidos` int(11) NOT NULL DEFAULT 0,
  `ultimo_intento` datetime NOT NULL,
  `bloqueado_hasta` datetime DEFAULT NULL,
  `bloqueos` int(11) NOT NULL DEFAULT 0,
  `ultima_ip` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`correo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
