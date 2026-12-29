SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS `usuarios`;
USE `usuarios`;
SET FOREIGN_KEY_CHECKS=0;

DROP TABLE IF EXISTS `usuarios`;

CREATE TABLE `usuarios` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(100) NOT NULL,
  `apellido` varchar(100) NOT NULL,
  `correo` varchar(150) NOT NULL,
  `telefono` varchar(20) DEFAULT NULL,
  `password` varchar(255) NOT NULL,
  `rol` enum('ADMIN','CAJERO','MESERO') NOT NULL DEFAULT 'CAJERO',
  `fecha_creacion` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `correo` (`correo`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

LOCK TABLES `usuarios` WRITE;

-- Usuario ADMIN inicial SOLO para desarrollo. Contrasena de prueba: Admin123! (cambiala antes de produccion).
INSERT INTO `usuarios` (`id`,`nombre`,`apellido`,`correo`,`telefono`,`password`,`rol`) VALUES (1,'Admin','Perrones','admin@perrones.local','0000000000','$2b$10$mEu23zwPRdVt2BXTNyLq5u1E9A2I1L5ymCLaHtRvYlMslHcP1kCgG','ADMIN');

UNLOCK TABLES;

DROP TABLE IF EXISTS `sesiones`;
DROP TABLE IF EXISTS `intentos_login`;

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

-- Registro de auditoria: quien hizo que y cuando. Los servicios escriben por HTTP con la clave interna;
-- solo el ADMIN lo consulta y la aplicacion nunca edita ni borra filas.
CREATE TABLE IF NOT EXISTS `auditoria` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `fecha` datetime NOT NULL DEFAULT current_timestamp(),
  `usuario_id` bigint(20) DEFAULT NULL,
  `usuario_nombre` varchar(150) DEFAULT NULL,
  `rol` varchar(20) DEFAULT NULL,
  `servicio` varchar(30) NOT NULL,
  `accion` varchar(60) NOT NULL,
  `entidad` varchar(40) DEFAULT NULL,
  `entidad_id` varchar(40) DEFAULT NULL,
  `detalle` varchar(500) DEFAULT NULL,
  `ip` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_auditoria_fecha` (`fecha`),
  KEY `idx_auditoria_usuario` (`usuario_id`, `fecha`),
  KEY `idx_auditoria_accion` (`accion`, `fecha`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
