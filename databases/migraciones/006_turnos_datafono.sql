-- Migracion 006: total del datafono al cerrar el turno (servicio de turnos).
-- Al cerrar, el cajero puede escribir el total que le da el datafono; se guarda para compararlo
-- con lo cobrado con tarjeta en el sistema. NULL = no lo anoto.
-- Solo AGREGA una columna; no modifica ni borra datos. Requiere la migracion 005.
-- Si ya la corriste, el ALTER dara "Duplicate column": es inofensivo.
-- (Una instalacion nueva con 5_turnos.sql ya trae todo esto: no hace falta correrla.)
SET NAMES utf8mb4;
USE `turnos`;

ALTER TABLE `turnos`
  ADD COLUMN `datafono_total` decimal(12,2) DEFAULT NULL AFTER `comprobantes_cantidad`;

SELECT COUNT(*) AS turnos_existentes FROM `turnos`.`turnos`;
