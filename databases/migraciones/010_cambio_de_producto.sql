-- Migracion 010: cambio de producto en una venta ya pagada (servicios facturacion y ordenes).
--
--   * facturacion.cambios: el lado del dinero. Quien lo hizo, el motivo, que producto se cambio
--     por cual, el excedente cobrado o la diferencia devuelta y con que metodo. El excedente
--     suma a las ventas del turno donde se hizo el cambio y la diferencia a sus devoluciones,
--     asi el cuadre de caja sigue cuadrando sin tocar ninguna factura ni turno cerrado.
--   * ordenes.cambios_producto: el lado del pedido (que linea cambio). Comparte la `referencia`
--     con la tabla de facturacion para poder cruzarlas (ver scripts/consistencia.sql).
--
-- Solo CREA tablas; no modifica ni borra datos. Se puede correr varias veces.
-- (Una instalacion nueva con 2_ordenes.sql y 3_facturacion.sql ya las trae.)
SET NAMES utf8mb4;

USE `facturacion`;

-- Cambio de un producto por otro en una venta ya pagada. Lo hace el cajero al instante (queda el
-- motivo para que el administrador lo revise). Si el producto nuevo cuesta mas, el excedente se
-- cobra en el momento y cuenta como VENTA del turno donde se hizo el cambio; si cuesta menos, la
-- diferencia se entrega al cliente en el momento y cuenta como DEVOLUCION de ese turno.
-- La factura original no se toca (los turnos ya cerrados tampoco).
CREATE TABLE IF NOT EXISTS `cambios` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `referencia` varchar(36) NOT NULL,
  `factura_id` bigint(20) NOT NULL,
  `orden_id` bigint(20) NOT NULL,
  `turno_id` bigint(20) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `detalle` json NOT NULL,
  `valor_excedente` decimal(12,2) NOT NULL DEFAULT 0.00,
  `valor_devuelto` decimal(12,2) NOT NULL DEFAULT 0.00,
  `metodo_pago` enum('EFECTIVO','TARJETA','TRANSFERENCIA') DEFAULT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cambio_referencia` (`referencia`),
  KEY `idx_cambio_factura` (`factura_id`),
  KEY `idx_cambio_turno` (`turno_id`),
  KEY `idx_cambio_usuario` (`usuario_id`),
  KEY `idx_cambio_fecha` (`creado_en`),
  CONSTRAINT `fk_cambio_factura` FOREIGN KEY (`factura_id`) REFERENCES `facturas` (`id`),
  CONSTRAINT `chk_cambio_valores` CHECK (`valor_excedente` >= 0 AND `valor_devuelto` >= 0
    AND (`valor_excedente` = 0 OR `valor_devuelto` = 0)
    AND ((`valor_excedente` = 0 AND `valor_devuelto` = 0) OR `metodo_pago` IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

USE `ordenes`;

-- Registro de cada cambio de producto hecho sobre una orden ya pagada (lo pide el MS Facturacion,
-- que guarda el lado del dinero con la misma `referencia`). Sirve para revisar y cuadrar.
CREATE TABLE IF NOT EXISTS `cambios_producto` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `referencia` varchar(36) NOT NULL,
  `orden_id` bigint(20) NOT NULL,
  `detalle_anterior_id` bigint(20) NOT NULL,
  `detalle_nuevo_id` bigint(20) NOT NULL,
  `producto_anterior_id` bigint(20) NOT NULL,
  `nombre_anterior` varchar(255) NOT NULL,
  `precio_anterior` decimal(10,2) NOT NULL,
  `producto_nuevo_id` bigint(20) NOT NULL,
  `nombre_nuevo` varchar(255) NOT NULL,
  `precio_nuevo` decimal(10,2) NOT NULL,
  `cantidad` int(11) NOT NULL,
  `estado_orden` varchar(20) NOT NULL,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cambio_producto_referencia` (`referencia`),
  KEY `idx_cambio_producto_orden` (`orden_id`),
  CONSTRAINT `fk_cambio_producto_orden` FOREIGN KEY (`orden_id`) REFERENCES `ordenes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

SELECT (SELECT COUNT(*) FROM `facturacion`.`facturas`) AS facturas_existentes,
       (SELECT COUNT(*) FROM `ordenes`.`ordenes`) AS ordenes_existentes;
