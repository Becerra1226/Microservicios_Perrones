SET NAMES utf8mb4;
SET time_zone = '+00:00';
CREATE DATABASE IF NOT EXISTS `ordenes`;
USE `ordenes`;
SET FOREIGN_KEY_CHECKS=0;

DROP TABLE IF EXISTS `detalle_orden`;

CREATE TABLE `detalle_orden` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `orden_id` bigint(20) NOT NULL,
  `producto_id` bigint(20) NOT NULL,
  `nombre_producto` varchar(255) NOT NULL,
  `precio_unitario` decimal(10,2) NOT NULL,
  `cantidad` int(11) NOT NULL,
  `subtotal` decimal(10,2) NOT NULL,
  `ronda` smallint(5) unsigned NOT NULL DEFAULT 1,
  `tomado_por_nombre` varchar(100) DEFAULT NULL,
  `sin` varchar(500) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `orden_id` (`orden_id`),
  CONSTRAINT `detalle_orden_ibfk_1` FOREIGN KEY (`orden_id`) REFERENCES `ordenes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

DROP TABLE IF EXISTS `mesas`;

CREATE TABLE `mesas` (
  `numero` tinyint(3) unsigned NOT NULL,
  `nombre` varchar(30) NOT NULL,
  `activa` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`numero`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `mesas` (`numero`,`nombre`) VALUES (1,'Mesa 1'),(2,'Mesa 2'),(3,'Mesa 3'),(4,'Mesa 4'),(5,'Mesa 5'),(6,'Mesa 6'),(7,'Mesa 7'),(8,'Mesa 8'),(9,'Mesa 9'),(10,'Mesa 10');

DROP TABLE IF EXISTS `ordenes`;

CREATE TABLE `ordenes` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `codigo` varchar(50) NOT NULL,
  `subtotal` decimal(10,2) NOT NULL,
  `total` decimal(10,2) NOT NULL,
  `estado` enum('PENDIENTE','ENTREGADA','CANCELADA','LISTA') NOT NULL DEFAULT 'PENDIENTE',
  `estado_pago` enum('PENDIENTE','PAGADA') NOT NULL DEFAULT 'PENDIENTE',
  `fecha_creacion` timestamp NOT NULL DEFAULT current_timestamp(),
  `mesa` tinyint(3) unsigned DEFAULT NULL,
  `paga_al_final` tinyint(1) NOT NULL DEFAULT 0,
  `tomado_por` bigint(20) DEFAULT NULL,
  `tomado_por_nombre` varchar(100) DEFAULT NULL,
  `mesa_activa` tinyint(3) unsigned GENERATED ALWAYS AS (case when `mesa` is not null and `estado` <> 'CANCELADA' and not (`estado` = 'ENTREGADA' and `estado_pago` = 'PAGADA') then `mesa` else NULL end) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `codigo` (`codigo`),
  UNIQUE KEY `uq_mesa_activa` (`mesa_activa`),
  KEY `idx_estado` (`estado`),
  KEY `idx_estado_pago` (`estado_pago`),
  KEY `idx_mesa` (`mesa`),
  CONSTRAINT `fk_ordenes_mesa` FOREIGN KEY (`mesa`) REFERENCES `mesas` (`numero`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Motivo de cada cancelacion (pedido o producto) para que el administrador la revise.
DROP TABLE IF EXISTS `cancelaciones`;
CREATE TABLE `cancelaciones` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `orden_id` bigint(20) NOT NULL,
  `tipo` enum('ORDEN','PRODUCTO') NOT NULL,
  `detalle_id` bigint(20) DEFAULT NULL,
  `producto_id` bigint(20) DEFAULT NULL,
  `nombre_producto` varchar(255) DEFAULT NULL,
  `cantidad` int(11) NOT NULL DEFAULT 0,
  `valor` decimal(12,2) NOT NULL DEFAULT 0.00,
  `motivo` varchar(255) NOT NULL,
  `estado_orden` varchar(20) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_cancelacion_orden` (`orden_id`),
  KEY `idx_cancelacion_fecha` (`creada_en`),
  CONSTRAINT `fk_cancelacion_orden` FOREIGN KEY (`orden_id`) REFERENCES `ordenes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Registro de cada cambio de producto hecho sobre una orden ya pagada (lo pide el MS Facturacion,
-- que guarda el lado del dinero con la misma `referencia`). Sirve para revisar y cuadrar.
DROP TABLE IF EXISTS `cambios_producto`;
CREATE TABLE `cambios_producto` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `referencia` varchar(36) NOT NULL,
  `orden_id` bigint(20) NOT NULL,
  `detalle_anterior_id` bigint(20) NOT NULL,
  `detalle_nuevo_id` bigint(20) NOT NULL,
  `producto_anterior_id` bigint(20) NOT NULL,
  `nombre_anterior` varchar(255) NOT NULL,
  `precio_anterior` decimal(10,2) NOT NULL,
  `producto_nuevo_id` bigint(20) NOT NULL,
  `nombre_nuevo` varchar(255) NOT NULL,
  `precio_nuevo` decimal(10,2) NOT NULL,
  `cantidad` int(11) NOT NULL,
  `estado_orden` varchar(20) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cambio_producto_referencia` (`referencia`),
  KEY `idx_cambio_producto_orden` (`orden_id`),
  CONSTRAINT `fk_cambio_producto_orden` FOREIGN KEY (`orden_id`) REFERENCES `ordenes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
