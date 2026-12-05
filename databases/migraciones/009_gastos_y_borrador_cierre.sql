-- Migracion 009: gastos del turno, devoluciones apartadas y cierre guardado (servicio turnos).
--
--   * gastos: lo que sale de la caja (o se paga con tarjeta / transferencia) durante el turno por
--     imprevistos. El cajero los apunta en cualquier momento y tambien al cerrar. Los gastos en
--     EFECTIVO bajan el efectivo esperado del cuadre; los otros dos metodos son informativos.
--   * turnos.gastos_* y devoluciones_apartadas*: foto del cierre. Las devoluciones apartadas son
--     devoluciones aprobadas que todavia no se entregaron al cliente: ese dinero se deja separado
--     en la caja y el cajero del siguiente turno lo entrega (ahi cuenta como gasto de ese turno).
--   * turnos.borrador_cierre: lo que el cajero lleva diligenciado del cierre (conteo, datafono,
--     notas...). Se guarda en el servidor ligado al turno y se borra al cerrarlo.
--
-- Solo AGREGA una tabla y columnas; no modifica ni borra datos existentes.
-- Se puede correr varias veces. (Una instalacion nueva con 5_turnos.sql ya trae todo esto.)
SET NAMES utf8mb4;
USE `turnos`;

CREATE TABLE IF NOT EXISTS `gastos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `turno_id` bigint(20) NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `valor` decimal(12,2) NOT NULL CHECK (`valor` > 0),
  `metodo_pago` enum('EFECTIVO','TARJETA','TRANSFERENCIA') NOT NULL DEFAULT 'EFECTIVO',
  `registrado_por` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_gasto_turno` (`turno_id`),
  CONSTRAINT `fk_gasto_turno` FOREIGN KEY (`turno_id`) REFERENCES `turnos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'gastos_efectivo') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `gastos_efectivo` decimal(12,2) DEFAULT NULL AFTER `solicitudes_pendientes`',
  'SELECT ''turnos.gastos_efectivo ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'gastos_tarjeta') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `gastos_tarjeta` decimal(12,2) DEFAULT NULL AFTER `gastos_efectivo`',
  'SELECT ''turnos.gastos_tarjeta ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'gastos_transferencia') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `gastos_transferencia` decimal(12,2) DEFAULT NULL AFTER `gastos_tarjeta`',
  'SELECT ''turnos.gastos_transferencia ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'gastos_cantidad') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `gastos_cantidad` int(11) DEFAULT NULL AFTER `gastos_transferencia`',
  'SELECT ''turnos.gastos_cantidad ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'devoluciones_apartadas') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `devoluciones_apartadas` decimal(12,2) DEFAULT NULL AFTER `gastos_cantidad`',
  'SELECT ''turnos.devoluciones_apartadas ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'devoluciones_apartadas_cantidad') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `devoluciones_apartadas_cantidad` int(11) DEFAULT NULL AFTER `devoluciones_apartadas`',
  'SELECT ''turnos.devoluciones_apartadas_cantidad ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'borrador_cierre') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `borrador_cierre` json DEFAULT NULL AFTER `devoluciones_apartadas_cantidad`',
  'SELECT ''turnos.borrador_cierre ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'borrador_actualizado_en') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `borrador_actualizado_en` timestamp NULL DEFAULT NULL AFTER `borrador_cierre`',
  'SELECT ''turnos.borrador_actualizado_en ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SELECT COUNT(*) AS turnos_existentes FROM `turnos`.`turnos`;
