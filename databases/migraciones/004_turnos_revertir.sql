-- Revierte la migracion 004. CUIDADO: borra la base "turnos" completa (todos los cierres de caja)
-- y las columnas turno_id / usuario_id de las facturas. Haz un respaldo antes si ya usaste turnos.
USE `facturacion`;
ALTER TABLE `facturas`
  DROP KEY `idx_factura_turno`,
  DROP KEY `idx_factura_usuario_fecha`,
  DROP COLUMN `turno_id`,
  DROP COLUMN `usuario_id`;
DROP DATABASE IF EXISTS `turnos`;
