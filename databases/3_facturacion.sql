SET NAMES utf8mb4;
SET time_zone = '+00:00';
CREATE DATABASE IF NOT EXISTS `facturacion`;
USE `facturacion`;
SET FOREIGN_KEY_CHECKS=0;

DROP TABLE IF EXISTS `facturas`;
CREATE TABLE `facturas` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `codigo` varchar(20) NOT NULL,
  `orden_id` bigint(20) NOT NULL,
  `turno_id` bigint(20) DEFAULT NULL,
  `usuario_id` bigint(20) DEFAULT NULL,
  `subtotal` decimal(10,2) NOT NULL,
  `propina` decimal(10,2) DEFAULT 0.00,
  `total` decimal(10,2) NOT NULL,
  `estado` enum('EMITIDA','ANULADA') NOT NULL DEFAULT 'EMITIDA',
  `fecha_facturacion` timestamp NOT NULL DEFAULT current_timestamp(),
  `anulada_en` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_orden` (`orden_id`),
  UNIQUE KEY `codigo` (`codigo`),
  KEY `idx_factura_turno` (`turno_id`),
  KEY `idx_factura_usuario_fecha` (`usuario_id`, `fecha_facturacion`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

DROP TABLE IF EXISTS `idempotency_keys`;

CREATE TABLE `idempotency_keys` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `idempotency_key` varchar(255) NOT NULL,
  `endpoint` varchar(100) NOT NULL,
  `response` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`response`)),
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `idempotency_key` (`idempotency_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

DROP TABLE IF EXISTS `pagos`;

CREATE TABLE `pagos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `factura_id` bigint(20) NOT NULL,
  `metodo_pago` enum('EFECTIVO','TARJETA','TRANSFERENCIA') NOT NULL,
  `valor` decimal(10,2) NOT NULL CHECK (`valor` > 0),
  `fecha_pago` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_factura_pago` (`factura_id`),
  CONSTRAINT `fk_factura_pago` FOREIGN KEY (`factura_id`) REFERENCES `facturas` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Lo que pide un cajero (anular, cambiar el metodo de pago, devolver parte) y el admin aprueba o rechaza.
DROP TABLE IF EXISTS `solicitudes`;
CREATE TABLE `solicitudes` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `factura_id` bigint(20) NOT NULL,
  `tipo` enum('ANULACION','CAMBIO_METODO','DEVOLUCION_PARCIAL') NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `detalle` json DEFAULT NULL,
  `estado` enum('PENDIENTE','APROBADA','RECHAZADA') NOT NULL DEFAULT 'PENDIENTE',
  `valor_maximo` decimal(12,2) NOT NULL DEFAULT 0.00,
  `valor_devolver` decimal(12,2) NOT NULL DEFAULT 0.00,
  `aplicada` tinyint(1) NOT NULL DEFAULT 0,
  `turno_id` bigint(20) DEFAULT NULL,
  `solicitado_por_id` bigint(20) NOT NULL,
  `solicitado_por_nombre` varchar(100) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT current_timestamp(),
  `resuelta_por_nombre` varchar(100) DEFAULT NULL,
  `resuelta_en` timestamp NULL DEFAULT NULL,
  `nota_admin` varchar(255) DEFAULT NULL,
  `devuelto` tinyint(1) NOT NULL DEFAULT 0,
  `metodo_devolucion` enum('EFECTIVO','TARJETA','TRANSFERENCIA') DEFAULT NULL,
  `devuelto_en` timestamp NULL DEFAULT NULL,
  `devuelto_por_id` bigint(20) DEFAULT NULL,
  `devuelto_por_nombre` varchar(100) DEFAULT NULL,
  `devuelto_turno_id` bigint(20) DEFAULT NULL,
  `pendiente_de_factura` bigint(20) GENERATED ALWAYS AS (if(`estado` = 'PENDIENTE', `factura_id`, NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_una_pendiente_por_factura` (`pendiente_de_factura`),
  KEY `idx_solicitud_factura` (`factura_id`),
  KEY `idx_solicitud_estado` (`estado`),
  KEY `idx_solicitud_turno` (`turno_id`),
  KEY `idx_solicitud_devuelto_turno` (`devuelto_turno_id`),
  KEY `idx_solicitud_usuario` (`solicitado_por_id`),
  CONSTRAINT `fk_solicitud_factura` FOREIGN KEY (`factura_id`) REFERENCES `facturas` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Cambio de un producto por otro en una venta ya pagada. Lo hace el cajero al instante (queda el
-- motivo para que el administrador lo revise). Si el producto nuevo cuesta mas, el excedente se
-- cobra en el momento y cuenta como VENTA del turno donde se hizo el cambio; si cuesta menos, la
-- diferencia se entrega al cliente en el momento y cuenta como DEVOLUCION de ese turno.
-- La factura original no se toca (los turnos ya cerrados tampoco).
DROP TABLE IF EXISTS `cambios`;
CREATE TABLE `cambios` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `referencia` varchar(36) NOT NULL,
  `factura_id` bigint(20) NOT NULL,
  `orden_id` bigint(20) NOT NULL,
  `turno_id` bigint(20) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `detalle` json NOT NULL,
  `valor_excedente` decimal(12,2) NOT NULL DEFAULT 0.00,
  `valor_devuelto` decimal(12,2) NOT NULL DEFAULT 0.00,
  `metodo_pago` enum('EFECTIVO','TARJETA','TRANSFERENCIA') DEFAULT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cambio_referencia` (`referencia`),
  KEY `idx_cambio_factura` (`factura_id`),
  KEY `idx_cambio_turno` (`turno_id`),
  KEY `idx_cambio_usuario` (`usuario_id`),
  KEY `idx_cambio_fecha` (`creado_en`),
  CONSTRAINT `fk_cambio_factura` FOREIGN KEY (`factura_id`) REFERENCES `facturas` (`id`),
  CONSTRAINT `chk_cambio_valores` CHECK (`valor_excedente` >= 0 AND `valor_devuelto` >= 0
    AND (`valor_excedente` = 0 OR `valor_devuelto` = 0)
    AND ((`valor_excedente` = 0 AND `valor_devuelto` = 0) OR `metodo_pago` IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
