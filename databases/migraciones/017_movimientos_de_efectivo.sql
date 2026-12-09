-- Migracion 017: retiros e ingresos de efectivo del turno (servicio turnos).
--
--   * movimientos_efectivo: plata que sale de la caja (RETIRO, ej. el jefe saca dinero) o entra a ella
--     (INGRESO, ej. un aporte para dar cambio) durante el turno, siempre con motivo. Un retiro baja el
--     efectivo esperado del cuadre y un ingreso lo sube. NO son gastos ni ventas: no salen en las
--     estadisticas de Ventas y gastos.
--   * turnos.retiros_efectivo, ingresos_efectivo y movimientos_efectivo_cantidad: foto del cierre.
--     Los turnos cerrados antes de esta migracion quedan con esas columnas en NULL (sin movimientos).
--
-- Solo AGREGA una tabla y columnas; no modifica ni borra datos existentes.
-- Se puede correr varias veces. (Una instalacion nueva con 5_turnos.sql ya trae todo esto.)
SET NAMES utf8mb4;
USE `turnos`;

CREATE TABLE IF NOT EXISTS `movimientos_efectivo` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `turno_id` bigint(20) NOT NULL,
  `tipo` enum('RETIRO','INGRESO') NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `valor` decimal(12,2) NOT NULL CHECK (`valor` > 0),
  `registrado_por` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_mov_efectivo_turno` (`turno_id`),
  CONSTRAINT `fk_mov_efectivo_turno` FOREIGN KEY (`turno_id`) REFERENCES `turnos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'retiros_efectivo') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `retiros_efectivo` decimal(12,2) DEFAULT NULL AFTER `gastos_cantidad`',
  'SELECT ''turnos.retiros_efectivo ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'ingresos_efectivo') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `ingresos_efectivo` decimal(12,2) DEFAULT NULL AFTER `retiros_efectivo`',
  'SELECT ''turnos.ingresos_efectivo ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'movimientos_efectivo_cantidad') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `movimientos_efectivo_cantidad` int(11) DEFAULT NULL AFTER `ingresos_efectivo`',
  'SELECT ''turnos.movimientos_efectivo_cantidad ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
