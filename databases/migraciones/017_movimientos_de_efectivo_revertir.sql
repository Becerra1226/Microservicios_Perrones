-- Revierte la migracion 017. CUIDADO: borra los retiros e ingresos de efectivo anotados y su foto en los cierres.
USE `turnos`;
DROP TABLE IF EXISTS `movimientos_efectivo`;
ALTER TABLE `turnos` DROP COLUMN `movimientos_efectivo_cantidad`, DROP COLUMN `ingresos_efectivo`, DROP COLUMN `retiros_efectivo`;
