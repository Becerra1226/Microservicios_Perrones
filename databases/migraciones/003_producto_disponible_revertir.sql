-- Revierte la migración 003 (columna `disponible` de productos).
--
-- OJO: se pierde la marca de agotado: los productos que estaban agotados vuelven
-- a aparecer como disponibles. No se borra ningún producto.
-- ANTES: haz un respaldo.

SET NAMES utf8mb4;
USE perrones;

ALTER TABLE productos DROP COLUMN disponible;
