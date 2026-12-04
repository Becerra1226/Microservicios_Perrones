-- Revierte la migracion 005. CUIDADO: borra los comprobantes anotados y las columnas nuevas de los turnos.
USE `turnos`;
DROP TABLE IF EXISTS `comprobantes`;
ALTER TABLE `turnos`
  DROP COLUMN `base_esperada`,
  DROP COLUMN `diferencia_apertura`,
  DROP COLUMN `nota_apertura`,
  DROP COLUMN `efectivo_deja`,
  DROP COLUMN `efectivo_retirado`,
  DROP COLUMN `comprobantes_total`,
  DROP COLUMN `comprobantes_cantidad`;
