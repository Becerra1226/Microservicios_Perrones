-- Migracion 004: servicio de turnos (abrir y cerrar caja).
-- 1) Crea la base "turnos" con su tabla (si no existe).
-- 2) Agrega a facturacion.facturas dos columnas NUEVAS y vacias para las facturas viejas:
--    turno_id (en que turno se cobro) y usuario_id (quien cobro).
-- No borra ni modifica datos existentes. Si ya la corriste, el ALTER dara "Duplicate column": es inofensivo.
SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS `turnos`;
USE `turnos`;

CREATE TABLE IF NOT EXISTS `turnos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `estado` enum('ABIERTO','CERRADO') NOT NULL DEFAULT 'ABIERTO',
  `base_efectivo` decimal(10,2) NOT NULL DEFAULT 0.00,
  `conteo_apertura` json DEFAULT NULL,
  `abierto_en` timestamp NOT NULL DEFAULT current_timestamp(),
  `cerrado_en` timestamp NULL DEFAULT NULL,
  `cerrado_por` varchar(100) DEFAULT NULL,
  `facturas` int(11) DEFAULT NULL,
  `total_ventas` decimal(12,2) DEFAULT NULL,
  `total_propinas` decimal(12,2) DEFAULT NULL,
  `ventas_efectivo` decimal(12,2) DEFAULT NULL,
  `ventas_tarjeta` decimal(12,2) DEFAULT NULL,
  `ventas_transferencia` decimal(12,2) DEFAULT NULL,
  `incluye_base` tinyint(1) DEFAULT NULL,
  `efectivo_esperado` decimal(12,2) DEFAULT NULL,
  `efectivo_contado` decimal(12,2) DEFAULT NULL,
  `diferencia` decimal(12,2) DEFAULT NULL,
  `conteo_cierre` json DEFAULT NULL,
  `notas` varchar(255) DEFAULT NULL,
  `turno_abierto_de` bigint(20) GENERATED ALWAYS AS (if(`estado` = 'ABIERTO', `usuario_id`, NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_un_turno_abierto` (`turno_abierto_de`),
  KEY `idx_turno_usuario` (`usuario_id`),
  KEY `idx_turno_abierto_en` (`abierto_en`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

USE `facturacion`;
ALTER TABLE `facturas`
  ADD COLUMN `turno_id` bigint(20) DEFAULT NULL AFTER `orden_id`,
  ADD COLUMN `usuario_id` bigint(20) DEFAULT NULL AFTER `turno_id`,
  ADD KEY `idx_factura_turno` (`turno_id`),
  ADD KEY `idx_factura_usuario_fecha` (`usuario_id`, `fecha_facturacion`);

SELECT COUNT(*) AS facturas_existentes, SUM(turno_id IS NULL) AS sin_turno FROM `facturacion`.`facturas`;
