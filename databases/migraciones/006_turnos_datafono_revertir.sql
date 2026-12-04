-- Revierte la migracion 006. CUIDADO: borra el total del datafono anotado en los turnos.
USE `turnos`;
ALTER TABLE `turnos`
  DROP COLUMN `datafono_total`;
