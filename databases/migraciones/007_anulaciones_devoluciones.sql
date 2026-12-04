-- Migracion 007: anulaciones, cambios de metodo de pago y devoluciones (servicios facturacion y turnos).
--
-- FACTURACION
--   * facturas.estado: EMITIDA (normal) o ANULADA (el admin aprobo anularla).
--     Una factura anulada NO se borra ni se resta de las ventas del turno donde se cobro:
--     la devolucion del dinero se cuenta en el turno donde se entrega (asi un turno cerrado nunca cambia).
--   * solicitudes (sin borrado en cascada: MySQL no lo permite junto a la columna generada): lo que pide un cajero (anular, cambiar el metodo de pago o devolver parte de un
--     producto). El admin la aprueba o la rechaza; si se aprueba con dinero a devolver, el cajero
--     confirma que ya lo devolvio y esa devolucion baja el efectivo (o datafono) esperado de SU turno.
-- TURNOS
--   * Foto del cierre: cuanto se devolvio en cada metodo y cuantas solicitudes quedaron pendientes.
--     NULL en los turnos cerrados antes de esta migracion.
--
-- Solo AGREGA columnas y una tabla; no modifica ni borra datos existentes.
-- Se puede correr varias veces: cada columna solo se agrega si todavia no existe.
-- (Una instalacion nueva con 3_facturacion.sql y 5_turnos.sql ya trae todo esto.)
SET NAMES utf8mb4;

USE `facturacion`;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'facturacion' AND TABLE_NAME = 'facturas' AND COLUMN_NAME = 'estado') = 0,
  'ALTER TABLE `facturacion`.`facturas` ADD COLUMN `estado` enum(''EMITIDA'',''ANULADA'') NOT NULL DEFAULT ''EMITIDA'' AFTER `total`',
  'SELECT ''facturas.estado ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'facturacion' AND TABLE_NAME = 'facturas' AND COLUMN_NAME = 'anulada_en') = 0,
  'ALTER TABLE `facturacion`.`facturas` ADD COLUMN `anulada_en` timestamp NULL DEFAULT NULL AFTER `fecha_facturacion`',
  'SELECT ''facturas.anulada_en ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

CREATE TABLE IF NOT EXISTS `solicitudes` (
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

USE `turnos`;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'devoluciones_efectivo') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `devoluciones_efectivo` decimal(12,2) DEFAULT NULL AFTER `datafono_total`',
  'SELECT ''turnos.devoluciones_efectivo ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'devoluciones_tarjeta') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `devoluciones_tarjeta` decimal(12,2) DEFAULT NULL AFTER `devoluciones_efectivo`',
  'SELECT ''turnos.devoluciones_tarjeta ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'devoluciones_transferencia') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `devoluciones_transferencia` decimal(12,2) DEFAULT NULL AFTER `devoluciones_tarjeta`',
  'SELECT ''turnos.devoluciones_transferencia ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'solicitudes_pendientes') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `solicitudes_pendientes` int(11) DEFAULT NULL AFTER `devoluciones_transferencia`',
  'SELECT ''turnos.solicitudes_pendientes ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SELECT COUNT(*) AS facturas_existentes FROM `facturacion`.`facturas`;
SELECT COUNT(*) AS turnos_existentes FROM `turnos`.`turnos`;
