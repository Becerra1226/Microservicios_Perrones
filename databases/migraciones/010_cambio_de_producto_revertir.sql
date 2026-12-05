-- Revierte la migracion 010. CUIDADO: borra el registro de todos los cambios de producto. Las
-- ordenes conservan los productos ya cambiados y el dinero del excedente o de la diferencia deja
-- de aparecer en las ventas y devoluciones de los turnos (los turnos cerrados guardan su foto).
USE `facturacion`;
DROP TABLE IF EXISTS `cambios`;
USE `ordenes`;
DROP TABLE IF EXISTS `cambios_producto`;
