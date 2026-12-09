-- Revierte la migracion 016. CUIDADO: borra los gastos sin turno (no tienen a donde volver);
-- los gastos de los turnos se conservan.
USE `turnos`;
DELETE FROM `gastos` WHERE `turno_id` IS NULL;
ALTER TABLE `gastos` MODIFY COLUMN `turno_id` bigint(20) NOT NULL;
