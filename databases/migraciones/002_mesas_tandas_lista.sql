-- Migración 002: mesas/fichas, estado LISTA y tandas de pedido
--
--   mesas         -> tabla nueva con las mesas (o fichas) del tablero: 1 a 10
--   ordenes       -> columnas nuevas: mesa, paga_al_final, mesa_activa; estado nuevo LISTA
--   detalle_orden -> columna nueva: ronda (tanda 1, 2, 3... de cada pedido)
--
-- NO se modifica ni se borra ningún dato existente:
--   - las órdenes que ya tienes quedan sin mesa (mesa = NULL) y con paga_al_final = 0
--   - todas las líneas de detalle que ya tienes quedan en la tanda 1
--   - las bases `productos`, `facturacion` y `usuarios` no se tocan
--
-- CUÁNDO EJECUTARLA: antes de reconstruir los contenedores con el código de mesas.
--   Es compatible con el código actual: no cambia nada de lo que ya funciona.
-- ANTES: haz un respaldo. Los ALTER TABLE de MySQL no se pueden deshacer con ROLLBACK.
-- Se ejecuta UNA sola vez: si ya estaba aplicada, el paso 2 falla y el script se detiene.
-- Para volver atrás: 002_mesas_tandas_lista_revertir.sql

SET NAMES utf8mb4;
USE ordenes;

-- 1) Tabla de mesas (o fichas). El nombre se puede cambiar después desde el panel de admin.
CREATE TABLE IF NOT EXISTS mesas (
  numero TINYINT UNSIGNED NOT NULL,
  nombre VARCHAR(30) NOT NULL,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (numero)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO mesas (numero, nombre) VALUES
  (1, 'Mesa 1'), (2, 'Mesa 2'), (3, 'Mesa 3'), (4, 'Mesa 4'), (5, 'Mesa 5'),
  (6, 'Mesa 6'), (7, 'Mesa 7'), (8, 'Mesa 8'), (9, 'Mesa 9'), (10, 'Mesa 10');

-- 2) Mesa de la orden y si se paga al final (cuenta abierta). Las órdenes viejas quedan en NULL / 0.
ALTER TABLE ordenes
  ADD COLUMN mesa TINYINT UNSIGNED NULL,
  ADD COLUMN paga_al_final TINYINT(1) NOT NULL DEFAULT 0;

-- 3) Estado nuevo LISTA (se agrega al final de la lista para no reescribir los datos)
ALTER TABLE ordenes
  MODIFY estado ENUM('PENDIENTE','ENTREGADA','CANCELADA','LISTA') NOT NULL DEFAULT 'PENDIENTE';

-- 4) "Mesa activa": el número de mesa mientras la orden sigue abierta, y NULL cuando ya
--    terminó (cancelada, o entregada y pagada). Con un índice UNICO sobre esa columna, la propia
--    base de datos garantiza que una mesa no tenga dos órdenes abiertas a la vez.
ALTER TABLE ordenes
  ADD COLUMN mesa_activa TINYINT UNSIGNED
    GENERATED ALWAYS AS (
      CASE
        WHEN mesa IS NOT NULL
         AND estado <> 'CANCELADA'
         AND NOT (estado = 'ENTREGADA' AND estado_pago = 'PAGADA')
        THEN mesa
        ELSE NULL
      END
    ) STORED;

ALTER TABLE ordenes
  ADD UNIQUE KEY uq_mesa_activa (mesa_activa),
  ADD KEY idx_mesa (mesa),
  ADD CONSTRAINT fk_ordenes_mesa FOREIGN KEY (mesa) REFERENCES mesas (numero);

-- 5) Tanda de cada línea del pedido (1 = primer pedido; 2, 3... = lo que se agrega después)
ALTER TABLE detalle_orden
  ADD COLUMN ronda SMALLINT UNSIGNED NOT NULL DEFAULT 1;

-- 6) Resumen para revisar el resultado
SELECT COUNT(*) AS mesas FROM mesas;
SELECT estado, estado_pago, COUNT(*) AS cantidad FROM ordenes GROUP BY estado, estado_pago ORDER BY estado, estado_pago;
SELECT COUNT(*) AS ordenes_con_mesa FROM ordenes WHERE mesa IS NOT NULL;
SELECT ronda, COUNT(*) AS lineas FROM detalle_orden GROUP BY ronda;
