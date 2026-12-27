-- Revision de coherencia entre ordenes y facturacion (solo LEE, no modifica nada).
-- Las dos bases viven en el mismo MySQL, por eso se pueden cruzar.
--
-- Como ejecutarlo (desde la carpeta del proyecto, en PowerShell):
--   docker cp scripts\consistencia.sql perrones_db:/tmp/consistencia.sql
--   docker exec perrones_db sh -c "mysql -uroot -t < /tmp/consistencia.sql"
--
-- Lo ideal es que las consultas 1 a 17, 23 a 27, 30 a 33, 35, 36, 38 a 41 y 43 a 45 devuelvan 0 filas (las marcadas "informativo" solo muestran datos).
-- Las revisiones 38 a 42 son del inventario y necesitan la migracion 014 (si no la aplicaste, dan error: es lo esperado).
-- Las revisiones 43 a 46 son de los gastos fijos y las categorias y necesitan la migracion 015.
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

SELECT '6. Ordenes CANCELADA que figuran como pagadas (salvo las anuladas con una factura ANULADA)' AS revision;
SELECT o.id, o.codigo, o.estado, o.estado_pago
FROM ordenes.ordenes o
WHERE o.estado = 'CANCELADA' AND o.estado_pago = 'PAGADA'
  AND NOT EXISTS (SELECT 1 FROM facturacion.facturas f WHERE f.orden_id = o.id AND f.estado = 'ANULADA');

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

SELECT '9. Facturas cuyo subtotal (mas lo que sumaron o restaron sus cambios de producto) no es el de su orden' AS revision;
SELECT f.id, f.codigo, f.subtotal AS subtotal_factura,
       COALESCE((SELECT SUM(c.valor_excedente - c.valor_devuelto) FROM facturacion.cambios c WHERE c.factura_id = f.id), 0) AS neto_cambios,
       o.subtotal AS subtotal_orden
FROM facturacion.facturas f
JOIN ordenes.ordenes o ON o.id = f.orden_id
WHERE f.subtotal + COALESCE((SELECT SUM(c.valor_excedente - c.valor_devuelto) FROM facturacion.cambios c WHERE c.factura_id = f.id), 0) <> o.subtotal;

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

SELECT '13. Turnos cerrados cuyo total guardado no coincide con sus facturas (mas el excedente cobrado en cambios de producto)' AS revision;
SELECT t.id, t.usuario_nombre, t.total_ventas AS total_guardado,
       COALESCE(SUM(f.total), 0) + COALESCE((SELECT SUM(c.valor_excedente) FROM facturacion.cambios c WHERE c.turno_id = t.id), 0) AS total_facturas
FROM turnos.turnos t
LEFT JOIN facturacion.facturas f ON f.turno_id = t.id
WHERE t.estado = 'CERRADO'
GROUP BY t.id, t.usuario_nombre, t.total_ventas
HAVING t.total_ventas <> total_facturas;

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

SELECT '22. (informativo) Turnos cerrados donde el datafono (ventas con tarjeta menos lo devuelto) o los comprobantes no cuadraron' AS revision;
SELECT id, usuario_nombre,
       ventas_tarjeta, COALESCE(devoluciones_tarjeta, 0) AS devuelto_tarjeta, datafono_total,
       ventas_transferencia, comprobantes_total
FROM turnos.turnos
WHERE estado = 'CERRADO'
  AND ((datafono_total IS NOT NULL AND datafono_total <> ventas_tarjeta - COALESCE(devoluciones_tarjeta, 0))
    OR (comprobantes_total IS NOT NULL AND comprobantes_total <> ventas_transferencia));


SELECT '23. Facturas ANULADA sin una solicitud de anulacion aprobada (o al reves)' AS revision;
SELECT f.id, f.codigo, f.estado, 'anulada sin solicitud aprobada' AS problema
FROM facturacion.facturas f
WHERE f.estado = 'ANULADA'
  AND NOT EXISTS (SELECT 1 FROM facturacion.solicitudes s
                  WHERE s.factura_id = f.id AND s.tipo = 'ANULACION' AND s.estado = 'APROBADA')
UNION ALL
SELECT f.id, f.codigo, f.estado, 'anulacion aprobada y la factura sigue emitida'
FROM facturacion.facturas f
JOIN facturacion.solicitudes s ON s.factura_id = f.id AND s.tipo = 'ANULACION' AND s.estado = 'APROBADA'
WHERE f.estado <> 'ANULADA';

SELECT '24. Facturas ANULADA cuya orden no quedo CANCELADA y pagada' AS revision;
SELECT f.id, f.codigo, o.id AS orden_id, o.estado, o.estado_pago
FROM facturacion.facturas f
JOIN ordenes.ordenes o ON o.id = f.orden_id
WHERE f.estado = 'ANULADA' AND NOT (o.estado = 'CANCELADA' AND o.estado_pago = 'PAGADA');

SELECT '25. Devoluciones mal registradas (valor mayor al permitido, sin turno o sin metodo)' AS revision;
SELECT id, factura_id, estado, valor_maximo, valor_devolver, devuelto, devuelto_turno_id, metodo_devolucion
FROM facturacion.solicitudes
WHERE valor_devolver > valor_maximo
   OR (estado <> 'APROBADA' AND (valor_devolver <> 0 OR devuelto = 1))
   OR (devuelto = 1 AND (devuelto_turno_id IS NULL OR metodo_devolucion IS NULL OR valor_devolver <= 0));

SELECT '26. Facturas a las que se les devolvio mas de lo que cobraron (contando lo que sumaron o restaron sus cambios de producto)' AS revision;
SELECT f.id, f.codigo, f.total,
       COALESCE((SELECT SUM(c.valor_excedente - c.valor_devuelto) FROM facturacion.cambios c WHERE c.factura_id = f.id), 0) AS neto_cambios,
       SUM(s.valor_devolver) AS devuelto_o_aprobado
FROM facturacion.facturas f
JOIN facturacion.solicitudes s ON s.factura_id = f.id AND s.estado = 'APROBADA'
GROUP BY f.id, f.codigo, f.total
HAVING SUM(s.valor_devolver) > f.total + neto_cambios;

SELECT '27. Turnos cerrados cuya foto de devoluciones no coincide con las solicitudes entregadas y las diferencias de cambios de producto' AS revision;
SELECT t.id, t.usuario_nombre,
       t.devoluciones_efectivo, t.devoluciones_tarjeta, t.devoluciones_transferencia,
       COALESCE(r.efectivo_real, 0) AS efectivo_real,
       COALESCE(r.tarjeta_real, 0) AS tarjeta_real,
       COALESCE(r.transferencia_real, 0) AS transferencia_real
FROM turnos.turnos t
LEFT JOIN (
  SELECT turno_id,
         SUM(CASE WHEN metodo = 'EFECTIVO' THEN valor ELSE 0 END) AS efectivo_real,
         SUM(CASE WHEN metodo = 'TARJETA' THEN valor ELSE 0 END) AS tarjeta_real,
         SUM(CASE WHEN metodo = 'TRANSFERENCIA' THEN valor ELSE 0 END) AS transferencia_real
  FROM (
    SELECT devuelto_turno_id AS turno_id, metodo_devolucion AS metodo, valor_devolver AS valor
    FROM facturacion.solicitudes WHERE devuelto = 1
    UNION ALL
    SELECT turno_id, metodo_pago, valor_devuelto
    FROM facturacion.cambios WHERE valor_devuelto > 0
  ) d
  GROUP BY turno_id
) r ON r.turno_id = t.id
WHERE t.estado = 'CERRADO' AND t.devoluciones_efectivo IS NOT NULL
  AND (t.devoluciones_efectivo <> COALESCE(r.efectivo_real, 0)
    OR t.devoluciones_tarjeta <> COALESCE(r.tarjeta_real, 0)
    OR t.devoluciones_transferencia <> COALESCE(r.transferencia_real, 0));

SELECT '28. (informativo) Solicitudes pendientes o con dinero aprobado que aun no se devuelve' AS revision;
SELECT s.id, f.codigo AS factura, s.tipo, s.estado, s.valor_devolver, s.solicitado_por_nombre, s.creada_en
FROM facturacion.solicitudes s
JOIN facturacion.facturas f ON f.id = s.factura_id
WHERE s.estado = 'PENDIENTE'
   OR (s.estado = 'APROBADA' AND s.valor_devolver > 0 AND s.devuelto = 0)
ORDER BY s.creada_en;

SELECT '29. (informativo) Ordenes canceladas SIN pagar y sin motivo guardado (las anteriores a la migracion 008 no lo tienen)' AS revision;
SELECT COUNT(*) AS canceladas_sin_motivo
FROM ordenes.ordenes o
WHERE o.estado = 'CANCELADA' AND o.estado_pago = 'PENDIENTE'
  AND NOT EXISTS (SELECT 1 FROM ordenes.cancelaciones c WHERE c.orden_id = o.id AND c.tipo = 'ORDEN');

SELECT '30. Cancelaciones sin motivo, o que no cuadran con su orden (tipo ORDEN en una orden que no esta cancelada)' AS revision;
SELECT c.id, c.orden_id, c.tipo, c.motivo, o.estado
FROM ordenes.cancelaciones c
JOIN ordenes.ordenes o ON o.id = c.orden_id
WHERE CHAR_LENGTH(TRIM(c.motivo)) < 5
   OR (c.tipo = 'ORDEN' AND o.estado <> 'CANCELADA');

SELECT '31. Ordenes con productos cancelados cuyo subtotal no es la suma de sus lineas' AS revision;
SELECT o.id, o.codigo, o.subtotal, COALESCE(SUM(d.subtotal), 0) AS suma_lineas
FROM ordenes.ordenes o
LEFT JOIN ordenes.detalle_orden d ON d.orden_id = o.id
WHERE EXISTS (SELECT 1 FROM ordenes.cancelaciones c WHERE c.orden_id = o.id AND c.tipo = 'PRODUCTO')
GROUP BY o.id, o.codigo, o.subtotal
HAVING o.subtotal <> COALESCE(SUM(d.subtotal), 0);

SELECT '32. Turnos cerrados cuya foto de gastos no coincide con los gastos anotados (migracion 009)' AS revision;
SELECT t.id AS turno, t.gastos_efectivo, t.gastos_tarjeta, t.gastos_transferencia, t.gastos_cantidad,
       COALESCE(SUM(CASE WHEN g.metodo_pago = 'EFECTIVO' THEN g.valor END), 0) AS efectivo_real,
       COALESCE(SUM(CASE WHEN g.metodo_pago = 'TARJETA' THEN g.valor END), 0) AS tarjeta_real,
       COALESCE(SUM(CASE WHEN g.metodo_pago = 'TRANSFERENCIA' THEN g.valor END), 0) AS transferencia_real,
       COUNT(g.id) AS cantidad_real
FROM turnos.turnos t
LEFT JOIN turnos.gastos g ON g.turno_id = t.id
WHERE t.estado = 'CERRADO' AND t.gastos_cantidad IS NOT NULL
GROUP BY t.id, t.gastos_efectivo, t.gastos_tarjeta, t.gastos_transferencia, t.gastos_cantidad
HAVING t.gastos_efectivo <> efectivo_real OR t.gastos_tarjeta <> tarjeta_real
    OR t.gastos_transferencia <> transferencia_real OR t.gastos_cantidad <> cantidad_real;

SELECT '33. Turnos cerrados que todavia guardan un borrador de cierre (se borra al cerrar)' AS revision;
SELECT id, usuario_nombre, cerrado_en
FROM turnos.turnos
WHERE estado = 'CERRADO' AND (borrador_cierre IS NOT NULL OR borrador_actualizado_en IS NOT NULL);

SELECT '34. (informativo) Devoluciones aprobadas por entregar: ese dinero debe estar apartado en la caja' AS revision;
SELECT COUNT(*) AS cantidad, COALESCE(SUM(valor_devolver), 0) AS total
FROM facturacion.solicitudes
WHERE estado = 'APROBADA' AND valor_devolver > 0 AND devuelto = 0;

SELECT '35. Cambios de producto mal registrados (excedente y devolucion a la vez, sin metodo, sin motivo o con un turno que no existe; migracion 010)' AS revision;
SELECT c.id, c.factura_id, c.turno_id, c.valor_excedente, c.valor_devuelto, c.metodo_pago
FROM facturacion.cambios c
LEFT JOIN turnos.turnos t ON t.id = c.turno_id
WHERE (c.valor_excedente > 0 AND c.valor_devuelto > 0)
   OR ((c.valor_excedente > 0 OR c.valor_devuelto > 0) AND c.metodo_pago IS NULL)
   OR CHAR_LENGTH(TRIM(c.motivo)) < 5
   OR t.id IS NULL;

SELECT '36. Cambios de producto que existen en un solo servicio (el caso [CRITICO] del log de facturacion)' AS revision;
SELECT 'esta en facturacion y no en ordenes' AS problema, c.id, c.referencia, c.orden_id
FROM facturacion.cambios c
LEFT JOIN ordenes.cambios_producto p ON p.referencia = c.referencia
WHERE p.id IS NULL
UNION ALL
SELECT 'esta en ordenes y no en facturacion', p.id, p.referencia, p.orden_id
FROM ordenes.cambios_producto p
LEFT JOIN facturacion.cambios c ON c.referencia = p.referencia
WHERE c.id IS NULL;

SELECT '37. (informativo) Cambios de producto por turno: lo cobrado de mas y lo entregado' AS revision;
SELECT c.turno_id, COUNT(*) AS cambios, SUM(c.valor_excedente) AS cobrado, SUM(c.valor_devuelto) AS entregado
FROM facturacion.cambios c
GROUP BY c.turno_id
ORDER BY c.turno_id DESC
LIMIT 20;

SELECT '38. Inventario: insumos cuyo stock no es la suma de sus movimientos (migracion 014)' AS revision;
SELECT i.id, i.nombre, i.stock, COALESCE(SUM(m.cantidad), 0) AS suma_de_movimientos
FROM inventario.insumos i
LEFT JOIN inventario.movimientos m ON m.insumo_id = i.id
GROUP BY i.id, i.nombre, i.stock
HAVING ABS(i.stock - COALESCE(SUM(m.cantidad), 0)) > 0.00005;

SELECT '39. Inventario: insumos cuyo ultimo movimiento no deja el stock que tiene el insumo' AS revision;
SELECT i.id, i.nombre, i.stock, u.stock_despues AS ultimo_movimiento
FROM inventario.insumos i
JOIN inventario.movimientos u ON u.id = (SELECT MAX(id) FROM inventario.movimientos WHERE insumo_id = i.id)
WHERE ABS(i.stock - u.stock_despues) > 0.00005;

SELECT '40. Inventario: recetas que usan un insumo desactivado' AS revision;
SELECT r.producto_id, r.insumo_id, i.nombre
FROM inventario.recetas r
JOIN inventario.insumos i ON i.id = r.insumo_id
WHERE i.activo = 0;

SELECT '41. Inventario: producciones sin sus dos movimientos (una salida y una entrada)' AS revision;
SELECT * FROM (
  SELECT p.id, p.creado_en,
    (SELECT COUNT(*) FROM inventario.movimientos m WHERE m.produccion_id = p.id AND m.tipo = 'PRODUCCION_SALIDA') AS salidas,
    (SELECT COUNT(*) FROM inventario.movimientos m WHERE m.produccion_id = p.id AND m.tipo = 'PRODUCCION_ENTRADA') AS entradas
  FROM inventario.producciones p
) revisadas
WHERE salidas <> 1 OR entradas <> 1;

SELECT '42. (informativo) Insumos agotados o por debajo de su minimo' AS revision;
SELECT id, nombre, unidad, stock, minimo
FROM inventario.insumos
WHERE activo = 1 AND (stock <= 0 OR (minimo > 0 AND stock <= minimo))
ORDER BY stock;


SELECT '43. Gastos fijos que terminan antes de empezar (migracion 015)' AS revision;
SELECT id, nombre, desde, hasta
FROM turnos.gastos_fijos
WHERE hasta IS NOT NULL AND hasta < desde;

SELECT '44. Gastos fijos con el mismo nombre y fechas que se cruzan (se contarian dos veces)' AS revision;
SELECT a.id AS id_a, b.id AS id_b, a.nombre, a.desde AS desde_a, a.hasta AS hasta_a, b.desde AS desde_b, b.hasta AS hasta_b
FROM turnos.gastos_fijos a
JOIN turnos.gastos_fijos b ON b.nombre = a.nombre AND b.id > a.id
WHERE a.desde <= COALESCE(b.hasta, '9999-12-31') AND b.desde <= COALESCE(a.hasta, '9999-12-31');

SELECT '45. Gastos del turno con una categoria que no existe' AS revision;
SELECT g.id, g.turno_id, g.categoria_id
FROM turnos.gastos g
LEFT JOIN turnos.categorias_gasto c ON c.id = g.categoria_id
WHERE g.categoria_id IS NOT NULL AND c.id IS NULL;

SELECT '46. (informativo) Gastos del turno sin categoria (los anteriores a la migracion 015 y los que se anotaron sin elegir)' AS revision;
SELECT COUNT(*) AS cantidad, COALESCE(SUM(valor), 0) AS total
FROM turnos.gastos
WHERE categoria_id IS NULL;

SELECT '47. Inventario: ingresos anulados sin su movimiento de anulacion (o anulaciones que no cuadran con el ingreso) (migracion 018)' AS revision;
SELECT c.id AS ingreso, c.insumo_id, c.cantidad, c.anulado_por_id, a.id AS anulacion, a.anula_id, a.cantidad AS cantidad_anulacion
FROM inventario.movimientos c
LEFT JOIN inventario.movimientos a ON a.id = c.anulado_por_id
WHERE c.anulado_por_id IS NOT NULL
  AND (a.id IS NULL OR a.tipo <> 'ANULACION_COMPRA' OR a.anula_id <> c.id OR a.insumo_id <> c.insumo_id OR ABS(a.cantidad + c.cantidad) > 0.00005);

SELECT '48. Inventario: movimientos de anulacion cuyo ingreso no apunta de vuelta a ellos o que no tienen motivo (migracion 018)' AS revision;
SELECT a.id AS anulacion, a.anula_id, a.motivo
FROM inventario.movimientos a
LEFT JOIN inventario.movimientos c ON c.id = a.anula_id
WHERE a.tipo = 'ANULACION_COMPRA'
  AND (c.id IS NULL OR c.anulado_por_id <> a.id OR a.motivo IS NULL OR CHAR_LENGTH(TRIM(a.motivo)) < 3);

SELECT '49. (informativo) Turnos cerrados con transferencias, sin ningun comprobante y sin la razon (los anteriores a la migracion 019 salen aqui y es normal)' AS revision;
SELECT id, usuario_nombre, cerrado_en, ventas_transferencia, devoluciones_transferencia
FROM turnos.turnos
WHERE estado = 'CERRADO'
  AND ventas_transferencia - COALESCE(devoluciones_transferencia, 0) > 0
  AND COALESCE(comprobantes_cantidad, 0) = 0
  AND comprobantes_nota IS NULL
ORDER BY id DESC
LIMIT 20;
