-- Migracion 018: anular un ingreso (compra) de inventario (servicio inventario).
--
--   * movimientos.tipo acepta ANULACION_COMPRA: el movimiento contrario que deja la anulacion
--     (resta lo que habia entrado). El ingreso original NO se borra: queda marcado como anulado y el
--     historial muestra quien lo anulo y por que.
--   * movimientos.anulado_por_id (en el ingreso) y movimientos.anula_id (en la anulacion): se apuntan
--     entre si. movimientos.gasto_id guarda el gasto de turnos que se anoto con esa compra, para poder
--     quitarlo al anular.
--   * Los movimientos que ya existian no cambian (quedan con esas columnas en NULL).
--
-- Solo AGREGA columnas y un valor al enum; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 6_inventario.sql ya trae esto.)
SET NAMES utf8mb4;
USE `inventario`;

SET @sql = IF((SELECT COLUMN_TYPE FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'inventario' AND TABLE_NAME = 'movimientos' AND COLUMN_NAME = 'tipo') NOT LIKE '%ANULACION_COMPRA%',
  'ALTER TABLE `inventario`.`movimientos` MODIFY COLUMN `tipo` enum(''COMPRA'',''PRODUCCION_ENTRADA'',''PRODUCCION_SALIDA'',''VENTA'',''DEVOLUCION_VENTA'',''MERMA'',''CONTEO'',''AJUSTE'',''ANULACION_COMPRA'') NOT NULL',
  'SELECT ''inventario.movimientos.tipo ya acepta ANULACION_COMPRA'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'inventario' AND TABLE_NAME = 'movimientos' AND COLUMN_NAME = 'anulado_por_id') = 0,
  'ALTER TABLE `inventario`.`movimientos` ADD COLUMN `anulado_por_id` bigint(20) DEFAULT NULL AFTER `produccion_id`',
  'SELECT ''inventario.movimientos.anulado_por_id ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'inventario' AND TABLE_NAME = 'movimientos' AND COLUMN_NAME = 'anula_id') = 0,
  'ALTER TABLE `inventario`.`movimientos` ADD COLUMN `anula_id` bigint(20) DEFAULT NULL AFTER `anulado_por_id`',
  'SELECT ''inventario.movimientos.anula_id ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'inventario' AND TABLE_NAME = 'movimientos' AND COLUMN_NAME = 'gasto_id') = 0,
  'ALTER TABLE `inventario`.`movimientos` ADD COLUMN `gasto_id` bigint(20) DEFAULT NULL AFTER `anula_id`',
  'SELECT ''inventario.movimientos.gasto_id ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
