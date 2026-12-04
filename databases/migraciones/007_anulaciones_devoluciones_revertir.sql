-- Revierte la migracion 007. CUIDADO: borra todas las solicitudes (anulaciones, cambios de metodo
-- y devoluciones) y la foto de devoluciones de los turnos. Las facturas quedan como EMITIDAS
-- aunque hubieran sido anuladas (la orden anulada sigue CANCELADA en el MS Ordenes).
USE `turnos`;
ALTER TABLE `turnos`
  DROP COLUMN `solicitudes_pendientes`,
  DROP COLUMN `devoluciones_transferencia`,
  DROP COLUMN `devoluciones_tarjeta`,
  DROP COLUMN `devoluciones_efectivo`;

USE `facturacion`;
DROP TABLE IF EXISTS `solicitudes`;
ALTER TABLE `facturas`
  DROP COLUMN `anulada_en`,
  DROP COLUMN `estado`;
