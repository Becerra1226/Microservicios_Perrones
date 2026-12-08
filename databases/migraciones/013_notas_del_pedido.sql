-- Migracion 013: notas del pedido en el servidor (servicio ordenes).
--
--   * detalle_orden.sin: lo que el cliente NO quiere en ese producto ("Sin cebolla", "Sin salsa"),
--     como una lista JSON de textos. Antes vivian solo en el navegador de quien tomo el pedido, asi
--     que la cajera no las veia si el pedido lo tomo un mesero desde otro equipo. Ahora las guarda
--     el servidor y la comanda las trae siempre, tambien al reimprimir. Las lineas anteriores quedan
--     con NULL (las notas que estaban en un navegador se siguen usando como respaldo).
--
-- Solo AGREGA una columna; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 2_ordenes.sql ya la trae.)
SET NAMES utf8mb4;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'detalle_orden' AND COLUMN_NAME = 'sin') = 0,
  'ALTER TABLE `ordenes`.`detalle_orden` ADD COLUMN `sin` varchar(500) DEFAULT NULL AFTER `tomado_por_nombre`',
  'SELECT ''ordenes.detalle_orden.sin ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
