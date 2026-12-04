-- Revision de coherencia entre ordenes y facturacion (solo LEE, no modifica nada).
-- Las dos bases viven en el mismo MySQL, por eso se pueden cruzar.
--
-- Como ejecutarlo (desde la carpeta del proyecto, en PowerShell):
--   docker cp scripts\consistencia.sql perrones_db:/tmp/consistencia.sql
--   docker exec perrones_db sh -c "mysql -uroot -t < /tmp/consistencia.sql"
--
-- Lo ideal es que las consultas 1 a 11 devuelvan 0 filas (la 12 y la 13 son solo informativas).
SET NAMES utf8mb4;

SELECT '1. Ordenes PAGADA sin factura (el caso [CRITICO] de los logs)' AS revision;
SELECT o.id, o.codigo, o.estado, o.estado_pago, o.total
FROM ordenes.ordenes o
LEFT JOIN facturacion.facturas f ON f.orden_id = o.id
WHERE o.estado_pago = 'PAGADA' AND f.id IS NULL;

SELECT '2. Facturas cuya orden no existe o no esta PAGADA' AS revision;
SELECT f.id, f.codigo, f.orden_id, o.estado, o.estado_pago
FROM facturacion.facturas f
LEFT JOIN ordenes.ordenes o ON o.id = f.orden_id
WHERE o.id IS NULL OR o.estado_pago <> 'PAGADA';

SELECT '3. Facturas cuyos pagos no suman el total' AS revision;
SELECT f.id, f.codigo, f.total, COALESCE(SUM(p.valor), 0) AS suma_pagos
FROM facturacion.facturas f
LEFT JOIN facturacion.pagos p ON p.factura_id = f.id
GROUP BY f.id, f.codigo, f.total
HAVING f.total <> COALESCE(SUM(p.valor), 0);

SELECT '4. Facturas donde total <> subtotal + propina' AS revision;
SELECT id, codigo, subtotal, propina, total
FROM facturacion.facturas
WHERE total <> subtotal + COALESCE(propina, 0);

SELECT '5. Ordenes ENTREGADA sin pagar que NO son cuenta abierta' AS revision;
SELECT id, codigo, estado, estado_pago, paga_al_final
FROM ordenes.ordenes
WHERE estado = 'ENTREGADA' AND estado_pago <> 'PAGADA' AND paga_al_final = 0;

SELECT '6. Ordenes CANCELADA que figuran como pagadas' AS revision;
SELECT id, codigo, estado, estado_pago
FROM ordenes.ordenes
WHERE estado = 'CANCELADA' AND estado_pago = 'PAGADA';

SELECT '7. Codigos temporales o claves de idempotencia sin respuesta (restos de un fallo)' AS revision;
SELECT 'factura' AS tipo, id, codigo AS dato FROM facturacion.facturas WHERE codigo NOT LIKE 'FAC-%'
UNION ALL
SELECT 'orden', id, codigo FROM ordenes.ordenes WHERE codigo NOT LIKE 'ORD-%'
UNION ALL
SELECT 'clave', id, idempotency_key FROM facturacion.idempotency_keys WHERE response = '{}';

SELECT '8. Ordenes cuyo subtotal no es la suma de sus lineas' AS revision;
SELECT o.id, o.codigo, o.subtotal, COALESCE(SUM(d.subtotal), 0) AS suma_lineas
FROM ordenes.ordenes o
LEFT JOIN ordenes.detalle_orden d ON d.orden_id = o.id
GROUP BY o.id, o.codigo, o.subtotal
HAVING o.subtotal <> COALESCE(SUM(d.subtotal), 0);

SELECT '9. Facturas cuyo subtotal no es el de su orden (se agregaron productos despues de cobrar)' AS revision;
SELECT f.id, f.codigo, f.subtotal AS subtotal_factura, o.subtotal AS subtotal_orden
FROM facturacion.facturas f
JOIN ordenes.ordenes o ON o.id = f.orden_id
WHERE f.subtotal <> o.subtotal;

SELECT '10. Mesas con una orden abierta que ya esta pagada y entregada (no deberia ocupar la mesa)' AS revision;
SELECT m.numero, o.id, o.codigo, o.estado, o.estado_pago
FROM ordenes.mesas m
JOIN ordenes.ordenes o ON o.mesa_activa = m.numero
WHERE o.estado = 'ENTREGADA' AND o.estado_pago = 'PAGADA';

SELECT '11. Pedidos abiertos en mesas desactivadas (no aparecen en el tablero)' AS revision;
SELECT m.numero, o.id, o.codigo, o.estado, o.estado_pago
FROM ordenes.mesas m
JOIN ordenes.ordenes o ON o.mesa_activa = m.numero
WHERE m.activa = 0;

SELECT '12. Facturas que apuntan a un turno que no existe' AS revision;
SELECT f.id, f.codigo, f.turno_id
FROM facturacion.facturas f
LEFT JOIN turnos.turnos t ON t.id = f.turno_id
WHERE f.turno_id IS NOT NULL AND t.id IS NULL;

SELECT '13. Turnos cerrados cuyo total guardado no coincide con sus facturas' AS revision;
SELECT t.id, t.usuario_nombre, t.total_ventas AS total_guardado, COALESCE(SUM(f.total), 0) AS total_facturas
FROM turnos.turnos t
LEFT JOIN facturacion.facturas f ON f.turno_id = t.id
WHERE t.estado = 'CERRADO'
GROUP BY t.id, t.usuario_nombre, t.total_ventas
HAVING t.total_ventas <> COALESCE(SUM(f.total), 0);

SELECT '14. Turnos cerrados donde diferencia <> contado - esperado' AS revision;
SELECT id, usuario_nombre, efectivo_esperado, efectivo_contado, diferencia
FROM turnos.turnos
WHERE estado = 'CERRADO' AND diferencia <> efectivo_contado - efectivo_esperado;

SELECT '15. Cajeros con mas de un turno abierto (no deberia pasar)' AS revision;
SELECT usuario_id, COUNT(*) AS abiertos
FROM turnos.turnos
WHERE estado = 'ABIERTO'
GROUP BY usuario_id
HAVING COUNT(*) > 1;

SELECT '16. Turnos cerrados donde lo que se deja + lo que se retira no es lo contado' AS revision;
SELECT id, usuario_nombre, efectivo_contado, efectivo_deja, efectivo_retirado
FROM turnos.turnos
WHERE estado = 'CERRADO' AND efectivo_deja IS NOT NULL
  AND efectivo_deja + efectivo_retirado <> efectivo_contado;

SELECT '17. Turnos cerrados cuyos comprobantes guardados no coinciden con la tabla de comprobantes' AS revision;
SELECT t.id, t.usuario_nombre, t.comprobantes_total AS total_guardado, COALESCE(SUM(c.valor), 0) AS total_tabla
FROM turnos.turnos t
LEFT JOIN turnos.comprobantes c ON c.turno_id = t.id
WHERE t.estado = 'CERRADO' AND t.comprobantes_total IS NOT NULL
GROUP BY t.id, t.usuario_nombre, t.comprobantes_total
HAVING t.comprobantes_total <> COALESCE(SUM(c.valor), 0);

SELECT '18. (informativo) Facturas sin turno (las anteriores a la migracion 004 no lo tienen)' AS revision;
SELECT COUNT(*) AS facturas_sin_turno
FROM facturacion.facturas
WHERE turno_id IS NULL;

SELECT '19. (informativo) Turnos abiertos ahora' AS revision;
SELECT id, usuario_nombre, base_efectivo, abierto_en
FROM turnos.turnos
WHERE estado = 'ABIERTO';

SELECT '20. (informativo) Ordenes por estado' AS revision;
SELECT estado, estado_pago, COUNT(*) AS cantidad
FROM ordenes.ordenes
GROUP BY estado, estado_pago
ORDER BY estado, estado_pago;

SELECT '21. (informativo) Mesas ocupadas ahora' AS revision;
SELECT m.numero, o.codigo, o.estado, o.estado_pago, o.paga_al_final, o.total
FROM ordenes.mesas m
JOIN ordenes.ordenes o ON o.mesa_activa = m.numero
ORDER BY m.numero;

SELECT '22. Turnos cerrados cuyo conteo de pagos por tarjeta o transferencia guardado no coincide con las facturas' AS revision;
SELECT t.id, t.usuario_nombre,
       t.tarjeta_pagos AS tarjeta_guardada,
       COALESCE(SUM(p.metodo_pago = 'TARJETA'), 0) AS tarjeta_real,
       t.transferencia_pagos AS transferencia_guardada,
       COALESCE(SUM(p.metodo_pago = 'TRANSFERENCIA'), 0) AS transferencia_real
FROM turnos.turnos t
LEFT JOIN facturacion.facturas f ON f.turno_id = t.id
LEFT JOIN facturacion.pagos p ON p.factura_id = f.id
WHERE t.estado = 'CERRADO' AND t.tarjeta_pagos IS NOT NULL
GROUP BY t.id, t.usuario_nombre, t.tarjeta_pagos, t.transferencia_pagos
HAVING t.tarjeta_pagos <> COALESCE(SUM(p.metodo_pago = 'TARJETA'), 0)
    OR t.transferencia_pagos <> COALESCE(SUM(p.metodo_pago = 'TRANSFERENCIA'), 0);

SELECT '23. (informativo) Turnos cerrados donde el datafono o los comprobantes no cuadraron con las ventas' AS revision;
SELECT id, usuario_nombre,
       tarjeta_pagos, datafono_cantidad, ventas_tarjeta, datafono_total,
       transferencia_pagos, comprobantes_cantidad, ventas_transferencia, comprobantes_total
FROM turnos.turnos
WHERE estado = 'CERRADO'
  AND ((datafono_cantidad IS NOT NULL AND (datafono_cantidad <> tarjeta_pagos OR datafono_total <> ventas_tarjeta))
    OR (transferencia_pagos IS NOT NULL AND (comprobantes_cantidad <> transferencia_pagos OR comprobantes_total <> ventas_transferencia)));
