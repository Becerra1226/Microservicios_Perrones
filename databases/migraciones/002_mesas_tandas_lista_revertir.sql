-- Revierte la migración 002 (mesas, estado LISTA y tandas).
--
-- OJO: solo úsala si todavía no hay datos del servicio de mesas que quieras conservar:
--   - las órdenes en estado LISTA pasan a PENDIENTE
--   - se pierde el número de mesa de las órdenes y la marca de "paga al final"
--   - se pierde la tanda de cada línea
-- ANTES: haz un respaldo.

SET NAMES utf8mb4;
USE ordenes;

UPDATE ordenes SET estado = 'PENDIENTE' WHERE estado = 'LISTA';

ALTER TABLE ordenes DROP FOREIGN KEY fk_ordenes_mesa;
ALTER TABLE ordenes DROP KEY uq_mesa_activa, DROP KEY idx_mesa;
ALTER TABLE ordenes DROP COLUMN mesa_activa;
ALTER TABLE ordenes DROP COLUMN mesa, DROP COLUMN paga_al_final;
ALTER TABLE ordenes
  MODIFY estado ENUM('PENDIENTE','ENTREGADA','CANCELADA') NOT NULL DEFAULT 'PENDIENTE';

ALTER TABLE detalle_orden DROP COLUMN ronda;

DROP TABLE mesas;

SELECT estado, estado_pago, COUNT(*) AS cantidad FROM ordenes GROUP BY estado, estado_pago ORDER BY estado, estado_pago;
