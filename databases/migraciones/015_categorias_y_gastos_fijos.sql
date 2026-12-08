-- Migracion 015: categorias de gasto y gastos fijos (servicio turnos).
--
--   * categorias_gasto: lista que administra el ADMIN (proveedores, transporte, arriendo...). Nunca se
--     borran, solo se desactivan, para que los gastos viejos conserven su categoria.
--   * gastos.categoria_id: categoria de cada gasto del turno (los gastos que ya existian quedan "sin
--     categoria").
--   * gastos_fijos: arriendo, nomina, servicios... Los define el ADMIN con su periodicidad (MENSUAL o
--     SEMANAL) y los reportes los reparten por dia. No tocan la caja de ningun turno.
--
-- Solo AGREGA tablas y una columna; no modifica ni borra datos existentes.
-- Se puede correr varias veces. (Una instalacion nueva con 5_turnos.sql ya trae todo esto.)
SET NAMES utf8mb4;
USE `turnos`;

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

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'gastos' AND COLUMN_NAME = 'categoria_id') = 0,
  'ALTER TABLE `turnos`.`gastos` ADD COLUMN `categoria_id` bigint(20) DEFAULT NULL AFTER `metodo_pago`',
  'SELECT ''turnos.gastos.categoria_id ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.STATISTICS
                WHERE TABLE_SCHEMA = 'turnos' AND TABLE_NAME = 'gastos' AND INDEX_NAME = 'idx_gasto_categoria') = 0,
  'ALTER TABLE `turnos`.`gastos` ADD KEY `idx_gasto_categoria` (`categoria_id`)',
  'SELECT ''idx_gasto_categoria ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
                WHERE CONSTRAINT_SCHEMA = 'turnos' AND TABLE_NAME = 'gastos' AND CONSTRAINT_NAME = 'fk_gasto_categoria') = 0,
  'ALTER TABLE `turnos`.`gastos` ADD CONSTRAINT `fk_gasto_categoria` FOREIGN KEY (`categoria_id`) REFERENCES `categorias_gasto` (`id`)',
  'SELECT ''fk_gasto_categoria ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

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

SELECT (SELECT COUNT(*) FROM `turnos`.`categorias_gasto`) AS categorias,
       (SELECT COUNT(*) FROM `turnos`.`gastos`) AS gastos_existentes;
