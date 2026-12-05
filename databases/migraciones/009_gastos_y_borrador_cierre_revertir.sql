-- Revierte la migracion 009. CUIDADO: borra todos los gastos registrados y los borradores de cierre
-- (los turnos cerrados pierden la foto de gastos y de devoluciones apartadas; el efectivo
-- esperado ya guardado en ellos no cambia).
USE `turnos`;
DROP TABLE IF EXISTS `gastos`;
ALTER TABLE `turnos`
  DROP COLUMN `borrador_actualizado_en`,
  DROP COLUMN `borrador_cierre`,
  DROP COLUMN `devoluciones_apartadas_cantidad`,
  DROP COLUMN `devoluciones_apartadas`,
  DROP COLUMN `gastos_cantidad`,
  DROP COLUMN `gastos_transferencia`,
  DROP COLUMN `gastos_tarjeta`,
  DROP COLUMN `gastos_efectivo`;
