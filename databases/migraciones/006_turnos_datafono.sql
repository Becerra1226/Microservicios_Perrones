-- Migracion 006: cuadre de transferencias y datafono por CANTIDAD ademas del valor (servicio de turnos).
-- Al cerrar el turno se guarda:
--   - tarjeta_pagos / transferencia_pagos: cuantas facturas se pagaron con tarjeta / transferencia
--     (para compararlas con las copias del datafono y con los comprobantes anotados).
--   - datafono_cantidad / datafono_total: lo que el cajero lee en el cierre del datafono
--     (cantidad de ventas y valor recaudado). NULL = no lo anoto.
-- Solo AGREGA columnas; no modifica ni borra datos. Requiere la migracion 005.
-- Si ya la corriste, el ALTER dara "Duplicate column": es inofensivo.
-- (Una instalacion nueva con 5_turnos.sql ya trae todo esto: no hace falta correrla.)
SET NAMES utf8mb4;
USE `turnos`;

ALTER TABLE `turnos`
  ADD COLUMN `tarjeta_pagos` int(11) DEFAULT NULL AFTER `comprobantes_cantidad`,
  ADD COLUMN `transferencia_pagos` int(11) DEFAULT NULL AFTER `tarjeta_pagos`,
  ADD COLUMN `datafono_cantidad` int(11) DEFAULT NULL AFTER `transferencia_pagos`,
  ADD COLUMN `datafono_total` decimal(12,2) DEFAULT NULL AFTER `datafono_cantidad`;

SELECT COUNT(*) AS turnos_existentes FROM `turnos`.`turnos`;
