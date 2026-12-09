-- Base de datos del MS Inventario (insumos, recetas, entradas, produccion, mermas y conteos).
-- Es una base NUEVA: no toca la base de productos. Las recetas guardan el id del producto del
-- menu (sin llave foranea, porque vive en otra base) y un producto borrado no rompe nada.
-- Todas las cantidades llevan hasta 4 decimales (por ejemplo 0.1500 kg = 150 g).
SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS `inventario`;
USE `inventario`;

-- Cada cosa que se cuenta: carne cruda (COMPRADO), bolsas de carne porcionada (PRODUCIDO), pan, queso...
CREATE TABLE IF NOT EXISTS `insumos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(80) NOT NULL,
  `unidad` varchar(20) NOT NULL,
  `tipo` enum('COMPRADO','PRODUCIDO') NOT NULL DEFAULT 'COMPRADO',
  `stock` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `minimo` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `costo_promedio` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_insumo_nombre` (`nombre`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cuanto de cada insumo gasta UNA unidad de un producto del menu (ej: hamburguesa = 1 bolsa de carne)
CREATE TABLE IF NOT EXISTS `recetas` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `producto_id` bigint(20) NOT NULL,
  `insumo_id` bigint(20) NOT NULL,
  `cantidad` decimal(14,4) NOT NULL CHECK (`cantidad` > 0),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_receta` (`producto_id`,`insumo_id`),
  KEY `idx_receta_insumo` (`insumo_id`),
  CONSTRAINT `fk_receta_insumo` FOREIGN KEY (`insumo_id`) REFERENCES `insumos` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cada vez que se produce algo (ej: 10 kg de carne cruda -> 60 bolsas)
CREATE TABLE IF NOT EXISTS `producciones` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `insumo_origen_id` bigint(20) NOT NULL,
  `cantidad_usada` decimal(14,4) NOT NULL,
  `insumo_resultado_id` bigint(20) NOT NULL,
  `cantidad_obtenida` decimal(14,4) NOT NULL,
  `peso_por_unidad` decimal(14,4) DEFAULT NULL,
  `perdida` decimal(14,4) DEFAULT NULL,
  `costo_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `notas` varchar(255) DEFAULT NULL,
  `usuario_id` bigint(20) DEFAULT NULL,
  `usuario_nombre` varchar(100) DEFAULT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_produccion_fecha` (`creado_en`),
  CONSTRAINT `fk_produccion_origen` FOREIGN KEY (`insumo_origen_id`) REFERENCES `insumos` (`id`),
  CONSTRAINT `fk_produccion_resultado` FOREIGN KEY (`insumo_resultado_id`) REFERENCES `insumos` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Todo lo que sube o baja el stock de un insumo. `cantidad` lleva signo (+ entra, - sale) y
-- el stock de `insumos` siempre es la suma de sus movimientos (scripts/consistencia.sql lo revisa).
CREATE TABLE IF NOT EXISTS `movimientos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `insumo_id` bigint(20) NOT NULL,
  `tipo` enum('COMPRA','PRODUCCION_ENTRADA','PRODUCCION_SALIDA','VENTA','DEVOLUCION_VENTA','MERMA','CONTEO','AJUSTE','ANULACION_COMPRA') NOT NULL,
  `cantidad` decimal(14,4) NOT NULL,
  `stock_despues` decimal(14,4) NOT NULL,
  `costo_unitario` decimal(14,4) DEFAULT NULL,
  `costo_total` decimal(14,2) DEFAULT NULL,
  `motivo` varchar(255) DEFAULT NULL,
  `referencia` varchar(60) DEFAULT NULL,
  `produccion_id` bigint(20) DEFAULT NULL,
  `anulado_por_id` bigint(20) DEFAULT NULL,
  `anula_id` bigint(20) DEFAULT NULL,
  `gasto_id` bigint(20) DEFAULT NULL,
  `usuario_id` bigint(20) DEFAULT NULL,
  `usuario_nombre` varchar(100) DEFAULT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_mov_insumo` (`insumo_id`,`creado_en`),
  KEY `idx_mov_referencia` (`referencia`),
  KEY `idx_mov_produccion` (`produccion_id`),
  CONSTRAINT `fk_mov_insumo` FOREIGN KEY (`insumo_id`) REFERENCES `insumos` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ventas ya descontadas (una fila por tanda o por devolucion): la clave evita descontar dos veces
-- si el servicio de pedidos repite la llamada.
CREATE TABLE IF NOT EXISTS `consumos` (
  `referencia` varchar(60) NOT NULL,
  `tipo` enum('VENTA','DEVOLUCION') NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`referencia`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
