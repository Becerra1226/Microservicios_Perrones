-- Revierte la migracion 013: se pierden las notas guardadas en el servidor (las comandas vuelven a
-- depender de las notas del navegador). Hay que volver tambien a la version anterior de ordenes.
SET NAMES utf8mb4;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'detalle_orden' AND COLUMN_NAME = 'sin') > 0,
  'ALTER TABLE `ordenes`.`detalle_orden` DROP COLUMN `sin`', 'SELECT 1');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
