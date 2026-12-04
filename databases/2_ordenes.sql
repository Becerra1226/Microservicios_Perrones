SET NAMES utf8mb4;
SET time_zone = '+00:00';
CREATE DATABASE IF NOT EXISTS `ordenes`;
USE `ordenes`;
SET FOREIGN_KEY_CHECKS=0;

DROP TABLE IF EXISTS `detalle_orden`;

CREATE TABLE `detalle_orden` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `orden_id` bigint(20) NOT NULL,
  `producto_id` bigint(20) NOT NULL,
  `nombre_producto` varchar(255) NOT NULL,
  `precio_unitario` decimal(10,2) NOT NULL,
  `cantidad` int(11) NOT NULL,
  `subtotal` decimal(10,2) NOT NULL,
  `ronda` smallint(5) unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `orden_id` (`orden_id`),
  CONSTRAINT `detalle_orden_ibfk_1` FOREIGN KEY (`orden_id`) REFERENCES `ordenes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=44 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

LOCK TABLES `detalle_orden` WRITE;

INSERT INTO `detalle_orden` (`id`,`orden_id`,`producto_id`,`nombre_producto`,`precio_unitario`,`cantidad`,`subtotal`) VALUES (1,1,21,'salchipapa La Legendaria',60500.00,1,60500.00),(2,1,2,'El divino',30000.00,1,30000.00),(3,2,21,'salchipapa La Legendaria',60500.00,1,60500.00),(4,2,2,'El divino',30000.00,1,30000.00),(5,3,25,'Tocineta',3500.00,1,3500.00),(6,3,7,'La Perroneta',56000.00,2,112000.00),(7,4,6,'La Resabiada',35000.00,2,70000.00),(8,4,7,'La Perroneta',56000.00,1,56000.00),(9,4,35,'Coca Cola Zero',7000.00,4,28000.00),(10,5,6,'La Resabiada',35000.00,1,35000.00),(11,5,7,'La Perroneta',56000.00,1,56000.00),(12,5,35,'Coca Cola Zero',7000.00,4,28000.00),(13,6,4,'El Ardido',29000.00,1,29000.00),(14,7,2,'El divino',30000.00,1,30000.00),(15,7,35,'Coca Cola Zero',7000.00,1,7000.00),(16,8,3,'La Golosa',34000.00,1,34000.00),(17,9,2,'El divino',30000.00,1,30000.00),(18,10,5,'El Perron',32000.00,1,32000.00),(19,11,5,'El Perron',32000.00,1,32000.00),(20,12,4,'El Ardido',29000.00,1,29000.00),(21,12,3,'La Golosa',34000.00,1,34000.00),(22,13,6,'La Resabiada',35000.00,1,35000.00),(23,13,7,'La Perroneta',56000.00,1,56000.00),(24,13,35,'Coca Cola Zero',7000.00,3,21000.00),(25,14,6,'La Resabiada',35000.00,1,35000.00),(26,14,7,'La Perroneta',56000.00,1,56000.00),(27,14,35,'Coca Cola Zero',7000.00,4,28000.00),(28,15,2,'El divino',30000.00,1,30000.00),(29,16,4,'El Ardido',29000.00,1,29000.00),(30,17,3,'La Golosa',34000.00,1,34000.00),(31,18,2,'El divino',30000.00,1,30000.00),(32,18,7,'La Perroneta',56000.00,1,56000.00),(33,18,26,'Huevos(Dos)',2500.00,1,2500.00),(34,18,34,'Coca Cola Regular',7000.00,1,7000.00),(35,18,36,'Ginger',7000.00,1,7000.00),(36,19,7,'La Perroneta',56000.00,1,56000.00),(37,20,4,'El Ardido',29000.00,1,29000.00),(38,20,3,'La Golosa',34000.00,1,34000.00),(39,21,6,'La Resabiada',35000.00,2,70000.00),(40,21,7,'La Perroneta',56000.00,1,56000.00),(41,21,35,'Coca Cola Zero',7000.00,4,28000.00),(42,22,8,'Perron Box',26000.00,1,26000.00),(43,23,3,'La Golosa',34000.00,1,34000.00);

UNLOCK TABLES;

DROP TABLE IF EXISTS `mesas`;

CREATE TABLE `mesas` (
  `numero` tinyint(3) unsigned NOT NULL,
  `nombre` varchar(30) NOT NULL,
  `activa` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`numero`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `mesas` (`numero`,`nombre`) VALUES (1,'Mesa 1'),(2,'Mesa 2'),(3,'Mesa 3'),(4,'Mesa 4'),(5,'Mesa 5'),(6,'Mesa 6'),(7,'Mesa 7'),(8,'Mesa 8'),(9,'Mesa 9'),(10,'Mesa 10');

DROP TABLE IF EXISTS `ordenes`;

CREATE TABLE `ordenes` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `codigo` varchar(50) NOT NULL,
  `subtotal` decimal(10,2) NOT NULL,
  `total` decimal(10,2) NOT NULL,
  `estado` enum('PENDIENTE','ENTREGADA','CANCELADA','LISTA') NOT NULL DEFAULT 'PENDIENTE',
  `estado_pago` enum('PENDIENTE','PAGADA') NOT NULL DEFAULT 'PENDIENTE',
  `fecha_creacion` timestamp NOT NULL DEFAULT current_timestamp(),
  `mesa` tinyint(3) unsigned DEFAULT NULL,
  `paga_al_final` tinyint(1) NOT NULL DEFAULT 0,
  `mesa_activa` tinyint(3) unsigned GENERATED ALWAYS AS (case when `mesa` is not null and `estado` <> 'CANCELADA' and not (`estado` = 'ENTREGADA' and `estado_pago` = 'PAGADA') then `mesa` else NULL end) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `codigo` (`codigo`),
  UNIQUE KEY `uq_mesa_activa` (`mesa_activa`),
  KEY `idx_estado` (`estado`),
  KEY `idx_estado_pago` (`estado_pago`),
  KEY `idx_mesa` (`mesa`),
  CONSTRAINT `fk_ordenes_mesa` FOREIGN KEY (`mesa`) REFERENCES `mesas` (`numero`)
) ENGINE=InnoDB AUTO_INCREMENT=24 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

LOCK TABLES `ordenes` WRITE;

INSERT INTO `ordenes` (`id`,`codigo`,`subtotal`,`total`,`estado`,`estado_pago`,`fecha_creacion`) VALUES (1,'ORD-1778132300861',90500.00,90500.00,'ENTREGADA','PAGADA','2026-05-07 05:38:20'),(2,'ORD-1783717268227',90500.00,90500.00,'ENTREGADA','PAGADA','2026-07-10 21:01:08'),(3,'ORD-1783720360372',115500.00,115500.00,'PENDIENTE','PAGADA','2026-07-10 21:52:40'),(4,'ORD-1783720684215',154000.00,154000.00,'ENTREGADA','PAGADA','2026-07-10 21:58:04'),(5,'ORD-1784160157163',119000.00,119000.00,'PENDIENTE','PENDIENTE','2026-07-16 00:02:37'),(6,'ORD-1784161410458',29000.00,29000.00,'PENDIENTE','PENDIENTE','2026-07-16 00:23:30'),(7,'ORD-1784161429652',37000.00,37000.00,'PENDIENTE','PENDIENTE','2026-07-16 00:23:49'),(8,'ORD-1784168178599',34000.00,34000.00,'PENDIENTE','PENDIENTE','2026-07-16 02:16:18'),(9,'ORD-1784168200859',30000.00,30000.00,'PENDIENTE','PENDIENTE','2026-07-16 02:16:40'),(10,'ORD-1784168232818',32000.00,32000.00,'PENDIENTE','PENDIENTE','2026-07-16 02:17:12'),(11,'ORD-1784168358050',32000.00,32000.00,'PENDIENTE','PENDIENTE','2026-07-16 02:19:18'),(12,'ORD-1784175719007',63000.00,63000.00,'PENDIENTE','PENDIENTE','2026-07-16 04:21:59'),(13,'ORD-1784236444091',112000.00,112000.00,'PENDIENTE','PAGADA','2026-07-16 21:14:04'),(14,'ORD-1784236880827',119000.00,119000.00,'ENTREGADA','PAGADA','2026-07-16 21:21:20'),(15,'ORD-1784239191555',30000.00,30000.00,'PENDIENTE','PENDIENTE','2026-07-16 21:59:51'),(16,'ORD-1784242614186',29000.00,29000.00,'PENDIENTE','PAGADA','2026-07-16 22:56:54'),(17,'ORD-1784242642613',34000.00,34000.00,'PENDIENTE','PAGADA','2026-07-16 22:57:22'),(18,'ORD-1784242902194',102500.00,102500.00,'PENDIENTE','PAGADA','2026-07-16 23:01:42'),(19,'ORD-1784242962579',56000.00,56000.00,'PENDIENTE','PAGADA','2026-07-16 23:02:42'),(20,'ORD-1784243013916',63000.00,63000.00,'PENDIENTE','PAGADA','2026-07-16 23:03:33'),(21,'ORD-1784264079773',154000.00,154000.00,'PENDIENTE','PENDIENTE','2026-07-17 04:54:39'),(22,'ORD-1784265743049',26000.00,26000.00,'PENDIENTE','PAGADA','2026-07-17 05:22:23'),(23,'ORD-1784265986811',34000.00,34000.00,'PENDIENTE','PAGADA','2026-07-17 05:26:26');

UNLOCK TABLES;