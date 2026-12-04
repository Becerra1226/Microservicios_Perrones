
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
  `rol` enum('ADMIN','CAJERO') NOT NULL DEFAULT 'CAJERO',
  `fecha_creacion` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `correo` (`correo`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

LOCK TABLES `usuarios` WRITE;

-- Usuario ADMIN inicial SOLO para desarrollo. Contrasena de prueba: Admin123! (cambiala antes de produccion).
INSERT INTO `usuarios` (`id`,`nombre`,`apellido`,`correo`,`telefono`,`password`,`rol`) VALUES (1,'Admin','Perrones','admin@perrones.local','0000000000','$2b$10$mEu23zwPRdVt2BXTNyLq5u1E9A2I1L5ymCLaHtRvYlMslHcP1kCgG','ADMIN');

UNLOCK TABLES;