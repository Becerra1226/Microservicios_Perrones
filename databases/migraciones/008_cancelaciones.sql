-- Migracion 008: motivo de cada cancelacion (servicio de ordenes).
--
-- Desde ahora cancelar un pedido, o quitar un producto de un pedido que aun no esta pagado,
-- exige escribir un MOTIVO. Cada cancelacion queda guardada en esta tabla para que el
-- administrador la revise despues: quien la hizo, que se cancelo, cuanto valia, el motivo y en
-- que estado estaba el pedido (por ejemplo ENTREGADA si el producto ya habia salido).
-- (Las ventas YA PAGADAS no pasan por aqui: se anulan o se devuelven con las solicitudes de la
--  migracion 007, que tambien llevan su motivo.)
--
-- Solo CREA una tabla; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 2_ordenes.sql ya la trae: no hace falta correrla.)
SET NAMES utf8mb4;
USE `ordenes`;

CREATE TABLE IF NOT EXISTS `cancelaciones` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `orden_id` bigint(20) NOT NULL,
  `tipo` enum('ORDEN','PRODUCTO') NOT NULL,
  `detalle_id` bigint(20) DEFAULT NULL,
  `producto_id` bigint(20) DEFAULT NULL,
  `nombre_producto` varchar(255) DEFAULT NULL,
  `cantidad` int(11) NOT NULL DEFAULT 0,
  `valor` decimal(12,2) NOT NULL DEFAULT 0.00,
  `motivo` varchar(255) NOT NULL,
  `estado_orden` varchar(20) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_cancelacion_orden` (`orden_id`),
  KEY `idx_cancelacion_fecha` (`creada_en`),
  CONSTRAINT `fk_cancelacion_orden` FOREIGN KEY (`orden_id`) REFERENCES `ordenes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

SELECT COUNT(*) AS ordenes_existentes FROM `ordenes`.`ordenes`;
