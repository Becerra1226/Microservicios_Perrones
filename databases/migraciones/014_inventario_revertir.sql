-- Revierte la migracion 014. CUIDADO: borra TODA la base "inventario" (insumos, recetas,
-- entradas, producciones, mermas, conteos e historial). Los pedidos y las ventas no cambian.
DROP DATABASE IF EXISTS `inventario`;
