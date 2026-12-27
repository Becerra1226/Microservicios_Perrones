-- Revierte la migracion 019. CUIDADO: borra las notas de "sin comprobantes" guardadas en los cierres.
USE `turnos`;
ALTER TABLE `turnos` DROP COLUMN `comprobantes_nota`;
