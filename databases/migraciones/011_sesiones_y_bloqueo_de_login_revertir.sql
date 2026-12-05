-- Revierte la migracion 011. Borra las sesiones y los contadores de intentos fallidos (todos tendran
-- que iniciar sesion de nuevo). Hay que volver tambien a la version anterior del servicio usuarios.
USE `usuarios`;
DROP TABLE IF EXISTS `sesiones`;
DROP TABLE IF EXISTS `intentos_login`;
