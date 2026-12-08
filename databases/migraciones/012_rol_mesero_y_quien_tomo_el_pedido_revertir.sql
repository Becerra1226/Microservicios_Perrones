-- Revierte la migracion 012. Los usuarios MESERO pasan a CAJERO (revisa quienes eran antes de correrla)
-- y se borra el nombre de quien tomo cada pedido (la comanda vuelve a depender del navegador).
-- Hay que volver tambien a la version anterior de los servicios usuarios y ordenes.
SET NAMES utf8mb4;

UPDATE `usuarios`.`usuarios` SET `rol` = 'CAJERO' WHERE `rol` = 'MESERO';
ALTER TABLE `usuarios`.`usuarios`
  MODIFY COLUMN `rol` enum('ADMIN','CAJERO') NOT NULL DEFAULT 'CAJERO';

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'ordenes' AND COLUMN_NAME = 'tomado_por_nombre') > 0,
  'ALTER TABLE `ordenes`.`ordenes` DROP COLUMN `tomado_por_nombre`', 'SELECT 1');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'ordenes' AND COLUMN_NAME = 'tomado_por') > 0,
  'ALTER TABLE `ordenes`.`ordenes` DROP COLUMN `tomado_por`', 'SELECT 1');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'detalle_orden' AND COLUMN_NAME = 'tomado_por_nombre') > 0,
  'ALTER TABLE `ordenes`.`detalle_orden` DROP COLUMN `tomado_por_nombre`', 'SELECT 1');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
