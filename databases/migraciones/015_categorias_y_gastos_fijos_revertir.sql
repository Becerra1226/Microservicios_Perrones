-- Revierte la migracion 015. CUIDADO: borra los gastos fijos y las categorias; los gastos de los
-- turnos se conservan (solo pierden su categoria).
USE `turnos`;
DROP TABLE IF EXISTS `gastos_fijos`;
ALTER TABLE `gastos` DROP FOREIGN KEY `fk_gasto_categoria`;
ALTER TABLE `gastos` DROP KEY `idx_gasto_categoria`, DROP COLUMN `categoria_id`;
DROP TABLE IF EXISTS `categorias_gasto`;
