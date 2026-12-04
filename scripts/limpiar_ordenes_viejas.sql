-- Ordena las ordenes viejas que quedaron de las pruebas. NO BORRA NADA: solo cambia su estado.
-- Solo toca ordenes creadas ANTES de hoy; lo de hoy no se toca.
--   1) Sin pagar y sin mesa  -> CANCELADA  (nadie las va a cobrar)
--   2) Ya pagadas, sin entregar -> ENTREGADA (ya pasaron los dias, se entregaron)
-- No toca la base de productos ni las facturas.
--
-- Como ejecutarlo (desde la carpeta del proyecto, en PowerShell):
--   docker cp scripts\limpiar_ordenes_viejas.sql perrones_db:/tmp/limpiar_viejas.sql
--   docker exec perrones_db sh -c "mysql -uroot -t < /tmp/limpiar_viejas.sql"
SET NAMES utf8mb4;

SELECT 'ANTES: ordenes por estado' AS paso;
SELECT estado, estado_pago, COUNT(*) AS cantidad
FROM ordenes.ordenes
GROUP BY estado, estado_pago
ORDER BY estado, estado_pago;

SELECT 'Se CANCELAN (sin pagar, sin mesa, anteriores a hoy)' AS paso;
SELECT id, codigo, estado, estado_pago, total, fecha_creacion
FROM ordenes.ordenes
WHERE estado IN ('PENDIENTE', 'LISTA') AND estado_pago = 'PENDIENTE'
  AND mesa IS NULL AND fecha_creacion < CURDATE();

UPDATE ordenes.ordenes
SET estado = 'CANCELADA'
WHERE estado IN ('PENDIENTE', 'LISTA') AND estado_pago = 'PENDIENTE'
  AND mesa IS NULL AND fecha_creacion < CURDATE();

SELECT 'Se marcan ENTREGADAS (ya pagadas, anteriores a hoy)' AS paso;
SELECT id, codigo, estado, estado_pago, total, fecha_creacion
FROM ordenes.ordenes
WHERE estado IN ('PENDIENTE', 'LISTA') AND estado_pago = 'PAGADA'
  AND fecha_creacion < CURDATE();

UPDATE ordenes.ordenes
SET estado = 'ENTREGADA'
WHERE estado IN ('PENDIENTE', 'LISTA') AND estado_pago = 'PAGADA'
  AND fecha_creacion < CURDATE();

SELECT 'DESPUES: ordenes por estado' AS paso;
SELECT estado, estado_pago, COUNT(*) AS cantidad
FROM ordenes.ordenes
GROUP BY estado, estado_pago
ORDER BY estado, estado_pago;
