-- Revierte la migracion 018. CUIDADO: borra las anulaciones de ingresos (y deja los ingresos anulados
-- como si nunca se hubieran anulado, con el stock ya descontado), asi que solo sirve en una base de
-- pruebas. Si hay anulaciones, las borra antes de quitar el valor del enum.
USE `inventario`;
DELETE FROM `movimientos` WHERE `tipo` = 'ANULACION_COMPRA';
ALTER TABLE `movimientos` DROP COLUMN `gasto_id`, DROP COLUMN `anula_id`, DROP COLUMN `anulado_por_id`;
ALTER TABLE `movimientos` MODIFY COLUMN `tipo` enum('COMPRA','PRODUCCION_ENTRADA','PRODUCCION_SALIDA','VENTA','DEVOLUCION_VENTA','MERMA','CONTEO','AJUSTE') NOT NULL;
