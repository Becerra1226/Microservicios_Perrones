-- Revierte la migracion 020. CUIDADO: borra TODO el registro de auditoria. Solo para una base de pruebas.
USE `usuarios`;
DROP TABLE IF EXISTS `auditoria`;
