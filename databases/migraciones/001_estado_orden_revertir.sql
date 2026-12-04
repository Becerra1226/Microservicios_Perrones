-- Revierte la migración 001: vuelve al esquema anterior (un solo campo estado con PAGADA/ENTREGADA/CANCELADA).
-- Se pierde la información de cobro (estado_pago). Las órdenes PENDIENTE vuelven a PAGADA,
-- que era el valor con el que el código anterior creaba todas las órdenes.
-- Si ya desplegaste el código nuevo, revierte también el código (git) antes de usar la aplicación.

SET NAMES utf8mb4;
USE ordenes;

ALTER TABLE ordenes DROP KEY idx_estado, DROP KEY idx_estado_pago;
ALTER TABLE ordenes
  MODIFY estado ENUM('PENDIENTE','PAGADA','ENTREGADA','CANCELADA') NOT NULL DEFAULT 'PENDIENTE';
UPDATE ordenes SET estado = 'PAGADA' WHERE estado = 'PENDIENTE';
ALTER TABLE ordenes
  MODIFY estado ENUM('PAGADA','ENTREGADA','CANCELADA') NOT NULL DEFAULT 'PAGADA';
ALTER TABLE ordenes DROP COLUMN estado_pago;

SELECT estado, COUNT(*) AS cantidad FROM ordenes GROUP BY estado ORDER BY estado;
