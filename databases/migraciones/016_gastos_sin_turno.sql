-- Migracion 016: gastos sin turno (servicio turnos).
--
--   * gastos.turno_id pasa a aceptar NULL. Un gasto "sin turno" es una compra de inventario que no
--     salio de la caja (la pago el jefe, ya venia paga) o que se dio de ingreso sin turno abierto:
--     cuenta como gasto variable en Ventas y gastos, pero NO toca el cuadre de ningun turno.
--   * Los gastos que ya existian no cambian.
--
-- Solo relaja una restriccion; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 5_turnos.sql ya trae esto.)
SET NAMES utf8mb4;
USE `turnos`;

SET @sql = IF((SELECT IS_NULLABLE FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'gastos' AND COLUMN_NAME = 'turno_id') = 'NO',
  'ALTER TABLE `turnos`.`gastos` MODIFY COLUMN `turno_id` bigint(20) NULL',
  'SELECT ''turnos.gastos.turno_id ya acepta NULL'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
