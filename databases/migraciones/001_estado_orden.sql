-- Migración 001: separa el estado de la orden en dos campos independientes
--   estado       -> servicio: PENDIENTE | ENTREGADA | CANCELADA
--   estado_pago  -> cobro:    PENDIENTE | PAGADA
--
-- CUÁNDO EJECUTARLA: junto con la reconstrucción de los contenedores (docker compose up -d --build).
--   El código anterior de órdenes inserta estado 'PAGADA' y fallaría con el esquema nuevo,
--   y el código nuevo necesita estas columnas.
-- ANTES: haz un respaldo. Los ALTER TABLE de MySQL no se pueden deshacer con ROLLBACK.
-- Se ejecuta UNA sola vez: si ya estaba aplicada, el paso 1 falla y el script se detiene sin cambiar nada.
-- Para volver atrás: 001_estado_orden_revertir.sql

SET NAMES utf8mb4;
USE ordenes;

-- 1) Nueva columna de cobro
ALTER TABLE ordenes
  ADD COLUMN estado_pago ENUM('PENDIENTE','PAGADA') NOT NULL DEFAULT 'PENDIENTE' AFTER estado;

-- 2) Las órdenes que ya tienen factura quedan como pagadas
UPDATE ordenes o
SET o.estado_pago = 'PAGADA'
WHERE EXISTS (SELECT 1 FROM facturacion.facturas f WHERE f.orden_id = o.id);

-- 3) 'estado' pasa de PAGADA/ENTREGADA/CANCELADA a PENDIENTE/ENTREGADA/CANCELADA.
--    Se hace en dos tiempos para no perder datos: primero se acepta todo, luego se convierte y se limpia.
ALTER TABLE ordenes
  MODIFY estado ENUM('PAGADA','PENDIENTE','ENTREGADA','CANCELADA') NOT NULL DEFAULT 'PENDIENTE';
UPDATE ordenes SET estado = 'PENDIENTE' WHERE estado = 'PAGADA';
ALTER TABLE ordenes
  MODIFY estado ENUM('PENDIENTE','ENTREGADA','CANCELADA') NOT NULL DEFAULT 'PENDIENTE';

-- 4) Índices para poder filtrar órdenes por estado
ALTER TABLE ordenes
  ADD KEY idx_estado (estado),
  ADD KEY idx_estado_pago (estado_pago);

-- 5) Resumen para revisar el resultado
SELECT estado, estado_pago, COUNT(*) AS cantidad FROM ordenes GROUP BY estado, estado_pago ORDER BY estado, estado_pago;
SELECT COUNT(*) AS entregadas_sin_pagar FROM ordenes WHERE estado = 'ENTREGADA' AND estado_pago = 'PENDIENTE';
