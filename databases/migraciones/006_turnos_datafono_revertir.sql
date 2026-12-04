-- Revierte la migracion 006. CUIDADO: borra lo que se anoto del datafono y los conteos guardados.
USE `turnos`;
ALTER TABLE `turnos`
  DROP COLUMN `tarjeta_pagos`,
  DROP COLUMN `transferencia_pagos`,
  DROP COLUMN `datafono_cantidad`,
  DROP COLUMN `datafono_total`;
