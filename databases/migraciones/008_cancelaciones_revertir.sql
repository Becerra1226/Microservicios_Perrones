-- Revierte la migracion 008. CUIDADO: borra el registro de motivos de cancelacion.
USE `ordenes`;
DROP TABLE IF EXISTS `cancelaciones`;
