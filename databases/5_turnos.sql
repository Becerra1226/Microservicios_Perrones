-- Base de datos del MS Turnos (abrir y cerrar caja).
-- Un cajero solo puede tener UN turno abierto a la vez (indice unico uq_un_turno_abierto).
SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS `turnos`;
USE `turnos`;

CREATE TABLE IF NOT EXISTS `turnos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `usuario_id` bigint(20) NOT NULL,
  `usuario_nombre` varchar(100) NOT NULL,
  `estado` enum('ABIERTO','CERRADO') NOT NULL DEFAULT 'ABIERTO',
  `base_efectivo` decimal(10,2) NOT NULL DEFAULT 0.00,
  `conteo_apertura` json DEFAULT NULL,
  `base_esperada` decimal(12,2) DEFAULT NULL,
  `diferencia_apertura` decimal(12,2) DEFAULT NULL,
  `nota_apertura` varchar(255) DEFAULT NULL,
  `abierto_en` timestamp NOT NULL DEFAULT current_timestamp(),
  `cerrado_en` timestamp NULL DEFAULT NULL,
  `cerrado_por` varchar(100) DEFAULT NULL,
  `facturas` int(11) DEFAULT NULL,
  `total_ventas` decimal(12,2) DEFAULT NULL,
  `total_propinas` decimal(12,2) DEFAULT NULL,
  `ventas_efectivo` decimal(12,2) DEFAULT NULL,
  `ventas_tarjeta` decimal(12,2) DEFAULT NULL,
  `ventas_transferencia` decimal(12,2) DEFAULT NULL,
  `incluye_base` tinyint(1) DEFAULT NULL,
  `efectivo_esperado` decimal(12,2) DEFAULT NULL,
  `efectivo_contado` decimal(12,2) DEFAULT NULL,
  `diferencia` decimal(12,2) DEFAULT NULL,
  `efectivo_deja` decimal(12,2) DEFAULT NULL,
  `efectivo_retirado` decimal(12,2) DEFAULT NULL,
  `comprobantes_total` decimal(12,2) DEFAULT NULL,
  `comprobantes_cantidad` int(11) DEFAULT NULL,
  `comprobantes_nota` varchar(255) DEFAULT NULL,
  `datafono_total` decimal(12,2) DEFAULT NULL,
  `devoluciones_efectivo` decimal(12,2) DEFAULT NULL,
  `devoluciones_tarjeta` decimal(12,2) DEFAULT NULL,
  `devoluciones_transferencia` decimal(12,2) DEFAULT NULL,
  `solicitudes_pendientes` int(11) DEFAULT NULL,
  `gastos_efectivo` decimal(12,2) DEFAULT NULL,
  `gastos_tarjeta` decimal(12,2) DEFAULT NULL,
  `gastos_transferencia` decimal(12,2) DEFAULT NULL,
  `gastos_cantidad` int(11) DEFAULT NULL,
  `retiros_efectivo` decimal(12,2) DEFAULT NULL,
  `ingresos_efectivo` decimal(12,2) DEFAULT NULL,
  `movimientos_efectivo_cantidad` int(11) DEFAULT NULL,
  `devoluciones_apartadas` decimal(12,2) DEFAULT NULL,
  `devoluciones_apartadas_cantidad` int(11) DEFAULT NULL,
  `borrador_cierre` json DEFAULT NULL,
  `borrador_actualizado_en` timestamp NULL DEFAULT NULL,
  `conteo_cierre` json DEFAULT NULL,
  `notas` varchar(255) DEFAULT NULL,
  `turno_abierto_de` bigint(20) GENERATED ALWAYS AS (if(`estado` = 'ABIERTO', `usuario_id`, NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_un_turno_abierto` (`turno_abierto_de`),
  KEY `idx_turno_usuario` (`usuario_id`),
  KEY `idx_turno_abierto_en` (`abierto_en`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Valor de cada transferencia que el cajero va anotando durante el turno (para cuadrar al cierre)
CREATE TABLE IF NOT EXISTS `comprobantes` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `turno_id` bigint(20) NOT NULL,
  `valor` decimal(10,2) NOT NULL CHECK (`valor` > 0),
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_comprobante_turno` (`turno_id`),
  CONSTRAINT `fk_comprobante_turno` FOREIGN KEY (`turno_id`) REFERENCES `turnos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Categorias de gasto (las administra el ADMIN; nunca se borran, solo se desactivan)
CREATE TABLE IF NOT EXISTS `categorias_gasto` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(50) NOT NULL,
  `activa` tinyint(1) NOT NULL DEFAULT 1,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_categoria_gasto_nombre` (`nombre`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT IGNORE INTO `categorias_gasto` (`nombre`) VALUES
  ('Proveedores e insumos'), ('Transporte'), ('Mantenimiento'), ('Servicios públicos'),
  ('Arriendo'), ('Nómina'), ('Otros');

-- Gastos del turno (imprevistos que salen de la caja o se pagan con otro metodo)
CREATE TABLE IF NOT EXISTS `gastos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `turno_id` bigint(20) DEFAULT NULL,
  `motivo` varchar(255) NOT NULL,
  `valor` decimal(12,2) NOT NULL CHECK (`valor` > 0),
  `metodo_pago` enum('EFECTIVO','TARJETA','TRANSFERENCIA') NOT NULL DEFAULT 'EFECTIVO',
  `categoria_id` bigint(20) DEFAULT NULL,
  `registrado_por` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_gasto_turno` (`turno_id`),
  KEY `idx_gasto_categoria` (`categoria_id`),
  CONSTRAINT `fk_gasto_turno` FOREIGN KEY (`turno_id`) REFERENCES `turnos` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_gasto_categoria` FOREIGN KEY (`categoria_id`) REFERENCES `categorias_gasto` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Gastos fijos (arriendo, nomina, servicios): los define el ADMIN con su periodicidad y los reportes
-- los reparten por dia. No tocan la caja de ningun turno.
CREATE TABLE IF NOT EXISTS `movimientos_efectivo` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `turno_id` bigint(20) NOT NULL,
  `tipo` enum('RETIRO','INGRESO') NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `valor` decimal(12,2) NOT NULL CHECK (`valor` > 0),
  `registrado_por` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_mov_efectivo_turno` (`turno_id`),
  CONSTRAINT `fk_mov_efectivo_turno` FOREIGN KEY (`turno_id`) REFERENCES `turnos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `gastos_fijos` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(80) NOT NULL,
  `categoria_id` bigint(20) DEFAULT NULL,
  `valor` decimal(12,2) NOT NULL CHECK (`valor` > 0),
  `periodicidad` enum('MENSUAL','SEMANAL') NOT NULL DEFAULT 'MENSUAL',
  `desde` date NOT NULL,
  `hasta` date DEFAULT NULL,
  `creado_por` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_gasto_fijo_fechas` (`desde`, `hasta`),
  KEY `idx_gasto_fijo_categoria` (`categoria_id`),
  CONSTRAINT `fk_gasto_fijo_categoria` FOREIGN KEY (`categoria_id`) REFERENCES `categorias_gasto` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
