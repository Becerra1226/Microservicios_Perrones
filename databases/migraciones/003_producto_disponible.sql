-- Migración 003: productos agotados (columna `disponible`)
--
--   productos -> columna nueva: disponible (1 = se vende, 0 = agotado/oculto)
--
-- NO se modifica ni se borra ningún dato: todos los productos que ya tienes quedan
-- disponibles (disponible = 1). Las demás bases no se tocan.
--
-- CUÁNDO EJECUTARLA: antes de reconstruir los contenedores con el panel de administración.
-- ANTES: haz un respaldo de la base `perrones` (productos); un ALTER TABLE no se deshace con ROLLBACK.
-- Se ejecuta UNA sola vez: si ya estaba aplicada, falla y el script se detiene.
-- Para volver atrás: 003_producto_disponible_revertir.sql

SET NAMES utf8mb4;
USE perrones;

ALTER TABLE productos
  ADD COLUMN disponible TINYINT(1) NOT NULL DEFAULT 1 AFTER categoria;

SELECT COUNT(*) AS productos, SUM(disponible = 1) AS disponibles FROM productos;
