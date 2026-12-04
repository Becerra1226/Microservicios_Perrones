-- Migracion 005: fondo de caja y comprobantes de transferencia (servicio de turnos).
-- - Apertura: cuanto deberia haber (lo que dejo el ultimo cierre), la diferencia y la nota.
-- - Cierre: cuanto se deja en la caja, cuanto se retira y la foto de los comprobantes.
-- - Tabla nueva "comprobantes": el valor de cada transferencia que el cajero va anotando.
-- Solo AGREGA columnas y una tabla; no modifica ni borra datos. Requiere la migracion 004.
-- Si ya la corriste, el ALTER dara "Duplicate column": es inofensivo.
-- (Una instalacion nueva con 5_turnos.sql ya trae todo esto: no hace falta correrla.)
SET NAMES utf8mb4;
USE `turnos`;

ALTER TABLE `turnos`
  ADD COLUMN `base_esperada` decimal(12,2) DEFAULT NULL AFTER `conteo_apertura`,
  ADD COLUMN `diferencia_apertura` decimal(12,2) DEFAULT NULL AFTER `base_esperada`,
  ADD COLUMN `nota_apertura` varchar(255) DEFAULT NULL AFTER `diferencia_apertura`,
  ADD COLUMN `efectivo_deja` decimal(12,2) DEFAULT NULL AFTER `diferencia`,
  ADD COLUMN `efectivo_retirado` decimal(12,2) DEFAULT NULL AFTER `efectivo_deja`,
  ADD COLUMN `comprobantes_total` decimal(12,2) DEFAULT NULL AFTER `efectivo_retirado`,
  ADD COLUMN `comprobantes_cantidad` int(11) DEFAULT NULL AFTER `comprobantes_total`;

CREATE TABLE IF NOT EXISTS `comprobantes` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `turno_id` bigint(20) NOT NULL,
  `valor` decimal(10,2) NOT NULL CHECK (`valor` > 0),
  `creado_en` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_comprobante_turno` (`turno_id`),
  CONSTRAINT `fk_comprobante_turno` FOREIGN KEY (`turno_id`) REFERENCES `turnos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

SELECT COUNT(*) AS turnos_existentes FROM `turnos`.`turnos`;
