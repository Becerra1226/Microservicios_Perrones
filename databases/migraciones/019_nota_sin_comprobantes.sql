-- Migracion 019: nota cuando hubo transferencias y no se anoto ningun comprobante (servicio turnos).
--
--   * turnos.comprobantes_nota: lo que escribe quien cierra el turno para explicar por que no hay
--     comprobantes (se me olvido, no llegaron...). Solo se guarda cuando se exigio: hubo
--     transferencias (netas de devoluciones) y la lista de comprobantes quedo vacia.
--   * Los turnos que ya existian quedan con la columna en NULL.
--
-- Solo AGREGA una columna; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 5_turnos.sql ya trae esto.)
SET NAMES utf8mb4;
USE `turnos`;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'turnos' AND COLUMN_NAME = 'comprobantes_nota') = 0,
  'ALTER TABLE `turnos`.`turnos` ADD COLUMN `comprobantes_nota` varchar(255) DEFAULT NULL AFTER `comprobantes_cantidad`',
  'SELECT ''turnos.comprobantes_nota ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
