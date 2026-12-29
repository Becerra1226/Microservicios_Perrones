-- Migracion 020: registro de auditoria (servicio usuarios).
--
--   * usuarios.auditoria: una fila por cada accion importante (quien, cuando, que y por que). Los
--     servicios la escriben por HTTP con la clave interna (POST /auditoria) y SOLO el ADMIN la consulta
--     (GET /auditoria). La aplicacion nunca edita ni borra filas: solo agrega.
--   * Es una tabla nueva: no toca ninguna otra, ni los productos.
--
-- Se puede correr varias veces. (Una instalacion nueva con 4_usuarios.sql ya trae esto.)
SET NAMES utf8mb4;
USE `usuarios`;

CREATE TABLE IF NOT EXISTS `auditoria` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `fecha` datetime NOT NULL DEFAULT current_timestamp(),
  `usuario_id` bigint(20) DEFAULT NULL,
  `usuario_nombre` varchar(150) DEFAULT NULL,
  `rol` varchar(20) DEFAULT NULL,
  `servicio` varchar(30) NOT NULL,
  `accion` varchar(60) NOT NULL,
  `entidad` varchar(40) DEFAULT NULL,
  `entidad_id` varchar(40) DEFAULT NULL,
  `detalle` varchar(500) DEFAULT NULL,
  `ip` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_auditoria_fecha` (`fecha`),
  KEY `idx_auditoria_usuario` (`usuario_id`, `fecha`),
  KEY `idx_auditoria_accion` (`accion`, `fecha`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
