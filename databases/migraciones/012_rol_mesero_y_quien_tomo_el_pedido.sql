-- Migracion 012: rol MESERO y quien tomo cada pedido (servicios usuarios y ordenes).
--
--   * usuarios.rol: agrega el rol MESERO. Toma pedidos y agrega tandas, cancela lo que aun no se
--     pago y marca lista/entregada; no cobra, no abre turno y no ve ventas.
--   * ordenes.tomado_por / tomado_por_nombre: quien tomo el pedido (id y nombre al momento de
--     tomarlo). detalle_orden.tomado_por_nombre: quien tomo cada tanda (otro mesero puede agregar
--     una tanda despues). Con esto la comanda dice siempre quien tomo el pedido, tambien al
--     reimprimirla desde otro equipo. Los pedidos anteriores quedan con NULL (no se sabe).
--
-- Solo AGREGA columnas y un valor al enum; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 2_ordenes.sql y 4_usuarios.sql ya lo trae.)
SET NAMES utf8mb4;

ALTER TABLE `usuarios`.`usuarios`
  MODIFY COLUMN `rol` enum('ADMIN','CAJERO','MESERO') NOT NULL DEFAULT 'CAJERO';

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'ordenes' AND COLUMN_NAME = 'tomado_por') = 0,
  'ALTER TABLE `ordenes`.`ordenes` ADD COLUMN `tomado_por` bigint(20) DEFAULT NULL AFTER `paga_al_final`',
  'SELECT ''ordenes.ordenes.tomado_por ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'ordenes' AND COLUMN_NAME = 'tomado_por_nombre') = 0,
  'ALTER TABLE `ordenes`.`ordenes` ADD COLUMN `tomado_por_nombre` varchar(100) DEFAULT NULL AFTER `tomado_por`',
  'SELECT ''ordenes.ordenes.tomado_por_nombre ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'ordenes' AND TABLE_NAME = 'detalle_orden' AND COLUMN_NAME = 'tomado_por_nombre') = 0,
  'ALTER TABLE `ordenes`.`detalle_orden` ADD COLUMN `tomado_por_nombre` varchar(100) DEFAULT NULL AFTER `ronda`',
  'SELECT ''ordenes.detalle_orden.tomado_por_nombre ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
