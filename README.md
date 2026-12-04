# Perrones / Facturate

Sistema de facturación y caja para un restaurante de comidas rápidas ("Perrones"). Sirve para tomar pedidos en mesa o en mostrador, cobrarlos, entregarlos y cuadrar la caja al final de cada turno. Está hecho con microservicios en Node.js, una base MySQL y un frontend en React.

Todo el dinero se maneja en **pesos enteros** (en Colombia no hay centavos): el sistema rechaza valores con decimales.

---

## Contenido

1. [Arquitectura](#arquitectura)
2. [Puesta en marcha](#puesta-en-marcha)
3. [Cómo se usa](#cómo-se-usa)
4. [Roles y permisos](#roles-y-permisos)
5. [Reglas de negocio](#reglas-de-negocio)
6. [API de cada servicio](#api-de-cada-servicio)
7. [Bases de datos y migraciones](#bases-de-datos-y-migraciones)
8. [Pruebas y revisión de datos](#pruebas-y-revisión-de-datos)
9. [Desarrollo](#desarrollo)
10. [Limitaciones conocidas y pendientes](#limitaciones-conocidas-y-pendientes)

---

## Arquitectura

```text
                       Navegador (frontend React, :5173)
                                      |
        +-----------+-----------+-----+-----+-------------+-----------+
        |           |           |           |             |
   usuarios      productos    ordenes    facturacion    turnos
     :3003         :3001       :3002        :3004        :3005
        |           |           |           |             |
        +-----------+-----------+-----+-----+-------------+
                                      |
                              MySQL 8 (:3306)
                 usuarios / perrones / ordenes / facturacion / turnos
```

| Servicio | Puerto | Base de datos | Qué hace |
|---|---|---|---|
| `usuarios` | 3003 | `usuarios` | Inicio de sesión, usuarios y roles (ADMIN / CAJERO). Emite el token. |
| `productos` | 3001 | `perrones` | Carta del restaurante: productos, precios, categorías y si están agotados. |
| `ordenes` | 3002 | `ordenes` | Pedidos, mesas, tandas y estados. |
| `facturacion` | 3004 | `facturacion` | Cobro (factura + pagos) y reportes de ventas. |
| `turnos` | 3005 | `turnos` | Apertura y cierre de caja, cuadre, comprobantes y datáfono. |
| `frontend` | 5173 | (ninguna) | Interfaz web para cajeros y administrador. |

**Cómo se hablan entre sí**

* Todos los servicios validan el mismo token (JWT HS256, firmado con `JWT_SECRET`) y se lo reenvían entre ellos cuando se llaman.
* `ordenes` consulta a `productos` para tomar el nombre y el precio de cada producto (guarda una copia, así borrar un producto no daña pedidos ni facturas viejas).
* `facturacion` marca la orden como pagada en `ordenes` y, antes de cobrar, le pregunta a `turnos` si quien cobra tiene un turno abierto.
* `turnos` le pide a `facturacion` las ventas de un turno al cerrarlo.
* Cada servicio tiene su propia base de datos dentro del mismo MySQL. No comparten tablas.

---

## Puesta en marcha

Requisitos: **Docker** y **Docker Compose**.

1. Copia las variables de entorno y completa el secreto de los tokens:

   ```bash
   cp .env.example .env
   # genera un secreto largo y pégalo en JWT_SECRET (mínimo 32 caracteres):
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

   El `.env` está ignorado por git. `JWT_EXPIRES_IN` (por defecto `12h`) es la duración de la sesión.

2. Si quieres cambiar las URLs que usa el navegador, copia `frontend/.env.example` a `frontend/.env` (por defecto apuntan a `localhost` y los puertos de la tabla de arriba).

3. Levanta todo:

   ```bash
   docker compose up -d --build
   ```

4. Abre <http://localhost:5173> e inicia sesión.

**Usuario inicial (solo para desarrollo):** `admin@perrones.local`. Su contraseña de prueba está en el comentario de `databases/4_usuarios.sql`. **Cámbiala antes de usar el sistema en serio.** Con ese usuario puedes crear los cajeros desde Administración → Usuarios. Las contraseñas deben tener mínimo 8 caracteres, una mayúscula, una minúscula, un número y un carácter especial.

**Zona horaria:** el sistema trabaja en hora de Colombia (`America/Bogota`, UTC-5) para que "hoy", los turnos y los reportes por día coincidan con el día real del restaurante.

### Cosas que conviene saber de la base de datos

* Los archivos de `./databases` solo se ejecutan **la primera vez**, cuando el volumen de MySQL está vacío. Si la base ya existe, los cambios de estructura se aplican con las migraciones (ver [más abajo](#bases-de-datos-y-migraciones)).
* **No uses `docker compose down -v`** salvo que quieras borrar toda la base: el `-v` elimina el volumen, incluidos los productos cargados.
* Antes de aplicar una migración, haz un respaldo:

  ```bash
  docker exec perrones_db sh -c "mysqldump -uroot --all-databases > /tmp/respaldo.sql"
  docker cp perrones_db:/tmp/respaldo.sql ./respaldo.sql
  ```

---

## Cómo se usa

### 1. Abrir turno

Para **cobrar** hace falta un turno abierto (tomar pedidos no lo exige). El turno se abre desde el botón **Menú** (arriba a la izquierda) → **Abrir turno**:

* Se cuenta la base de efectivo con la que se abre la caja, con el panel de billetes y monedas (solo se escribe la cantidad de cada uno y el total se calcula) o escribiendo el total.
* El sistema compara esa base con lo que **dejó el último turno cerrado** (de cualquier cajero, porque el cajón es el mismo). Si no coincide, **deja abrir igual** pero pide una nota explicando la diferencia, ya que el error pudo ser de quien cerró o de quien cuenta.
* Cada cajero tiene su propia caja: solo puede tener un turno abierto a la vez.

Arriba a la derecha hay un indicador discreto: punto verde "Turno abierto" o gris "Sin turno abierto".

### 2. Tomar pedidos (pantalla principal: Mesas)

La pantalla principal es un tablero de mesas con su estado (libre, en preparación, lista, entregada). Se actualiza sola cada pocos segundos.

* **Mesa libre:** se toca y se abre directo la toma de pedido.
* **Mesa ocupada:** muestra el resumen por tandas, las notas y las acciones (marcar lista, entregar, agregar más productos, cobrar, cancelar).
* **Venta sin número:** para ventas de mostrador (sin mesa).
* **Cuenta abierta:** el cliente en la mesa pide, come y paga al final. Se puede entregar antes de pagar.
* **Pedido que paga primero** (con ficha): no se entrega sin haber pagado.
* Una mesa puede crecer por **tandas**: a la misma cuenta se le agregan productos (tanda 2, 3...). Si ya estaba lista o entregada, vuelve a "pendiente" para que cocina vea lo nuevo.
* Los productos agotados no aparecen en la toma de pedido.
* Las notas tipo "sin ingredientes" se guardan solo en el navegador de quien las escribe (no viajan al servidor).

### 3. Cobrar

Desde el pedido se pasa a la pantalla de pago:

* Se puede pagar con **efectivo, tarjeta, transferencia o una mezcla** (por ejemplo, una parte en efectivo y otra con tarjeta), con propina opcional (ninguna, 10 % o un valor a elección; siempre en pesos enteros).
* La suma de los pagos debe ser igual al total. Si no hay turno abierto, el cobro se bloquea y la pantalla avisa (con un botón para abrirlo) **antes** de crear nada.
* Si falla la conexión a mitad de un cobro, reintentar es seguro: el sistema usa una clave de idempotencia y nunca duplica una factura.
* Si alguien agregó productos al pedido mientras se cobraba, el cobro se rechaza (el total cambió) en vez de cobrar mal.

### 4. Entregar

La pantalla **Entregas** lista los pedidos ya pagados que faltan por entregar. Al entregar un pedido pagado, la mesa queda libre.

### 5. Revisar mis ventas

**Menú → Mi turno y ventas** muestra, para el turno abierto:

* Tarjetas con el efectivo que debe haber en caja, lo cobrado por transferencia y por tarjeta.
* El **Resumen de ventas**, con pestañas "Ventas de este turno" y "Mis ventas de hoy": totales, y cuatro botones para **filtrar por método de pago** (Todas / Efectivo / Tarjeta / Transferencia). La lista muestra con qué pagó cada factura. Sirve para encontrar una factura mal hecha: por ejemplo, si te falta plata, filtras por transferencia y revisas cuál venta no tiene su comprobante.
* **Mis turnos recientes:** al tocar uno se abre un detalle con dos pestañas, "Cuadre del cierre" y "Resumen de ventas" de ese turno, para revisarlo de nuevo.

### 6. Cerrar turno

**Menú → Cerrar turno.** Es un formulario de cinco pasos:

1. **Cuenta el efectivo** de la caja con el panel de billetes y monedas. Se compara con lo esperado (base + ventas en efectivo, o solo las ventas si desmarcas "mi conteo incluye la base") y muestra si cuadra, sobra o falta.
2. **¿Cuánto dejas en la caja?** Lo que quede se guarda y es lo que se espera al abrir el siguiente turno. El resto se retira.
3. **Transferencias:** se anota el **valor de cada comprobante** (la foto queda en el celular del cajero). La suma se compara contra lo cobrado por transferencia, **solo por valor** (no por cantidad, porque un mismo pedido puede pagarse con dos transferencias). Un desplegable muestra las ventas por transferencia para encontrar la que falta. Los comprobantes no son obligatorios.
4. **Datáfono (obligatorio):** se escribe el **total** que dice el papel del datáfono (0 si no hubo ventas con tarjeta) y se compara contra lo cobrado con tarjeta en el sistema. Sin este dato no se puede cerrar el turno.
5. **Notas** opcionales.

Al terminar aparece el resumen del cierre, resaltando cuánto queda en la caja para el siguiente turno. Una diferencia en cualquier cuadre **no bloquea** el cierre: queda registrada para quien revise.

### 7. Administración (solo ADMIN)

En **Menú → Administración**:

* **Productos:** crear, editar, borrar, cambiar precio y marcar agotado / disponible.
* **Usuarios:** crear cajeros y administradores, editar y borrar.
* **Mesas:** cambiar la cantidad de mesas (de 1 a 99). No deja quitar una mesa que tenga un pedido abierto.
* **Turnos:** historial por fechas y estado, con la diferencia total, la marca de "base distinta" en las aperturas y lo que dejó cada turno en caja. Al abrir un turno se ve su cuadre y su resumen de ventas con filtro. También puede **cerrar el turno de otro cajero** (por ejemplo, si se fue sin cerrarlo).
* **Ventas:** resumen por rango de fechas (hoy, ayer, últimos 7 días, este mes o fechas a elección), con el mismo filtro por método de pago.

El menú también tiene **Cerrar sesión** en la parte de abajo.

---

## Roles y permisos

Todas las rutas (menos el inicio de sesión) exigen un token válido. Hay dos roles:

| Acción | CAJERO | ADMIN |
|---|:---:|:---:|
| Ver productos y tablero de mesas | Sí | Sí |
| Tomar pedidos, agregar tandas, cambiar estados, cancelar | Sí | Sí |
| Cobrar (con turno abierto) | Sí | Sí |
| Abrir / cerrar su propio turno, anotar comprobantes | Sí | Sí |
| Ver sus propias ventas (turno, día y turnos pasados) | Sí | Sí |
| Crear, editar o borrar productos | No | Sí |
| Gestionar usuarios | No | Sí |
| Cambiar la cantidad de mesas | No | Sí |
| Resumen de ventas general por fechas | No | Sí |
| Historial de turnos de todos y cerrar el turno de otro | No | Sí |

Un administrador no puede borrarse a sí mismo ni quitarse el rol de ADMIN (así siempre queda al menos uno).

---

## Reglas de negocio

**Pedidos**

* Estado del pedido: `PENDIENTE`, `LISTA`, `ENTREGADA` o `CANCELADA`. `ENTREGADA` y `CANCELADA` son finales; `LISTA` puede volver a `PENDIENTE` si se agregan productos.
* Estado de pago: `PENDIENTE` o `PAGADA`.
* Una mesa solo puede tener **una orden abierta** a la vez (lo garantiza la base de datos). Se libera cuando la orden queda entregada y pagada, o cancelada.
* Solo se puede cancelar un pedido sin pagar y de una sola tanda.
* No se puede pedir un producto agotado.

**Cobro**

* Factura, pagos y clave de idempotencia se guardan en una sola transacción. Una orden solo se factura una vez.
* El total cobrado se compara con el de la orden en el momento exacto de pagar (candado del total).
* Si algo falla después de marcar la orden como pagada, el sistema deshace el pago; si no pudiera, deja un mensaje `[CRITICO]` en el log y la revisión de consistencia lo detecta.
* Cada factura guarda el turno y el usuario que la cobró.

**Turnos**

* Una caja por cajero. Sin turno abierto no se puede cobrar (tampoco el ADMIN).
* Efectivo esperado = ventas en efectivo (+ la base, si el conteo la incluye). Diferencia = contado − esperado.
* El cierre guarda una "foto" de todas las cifras (ventas por método, esperado, contado, diferencia, lo que se dejó y se retiró, comprobantes y total del datáfono), así el historial no cambia aunque después se edite algo.
* El cierre se hace una sola vez: si dos cierres llegan a la vez, solo uno gana.
* El total del datáfono es obligatorio para cerrar. Los comprobantes y las notas no.

---

## API de cada servicio

Todas las peticiones llevan `Authorization: Bearer <token>` (el token lo entrega el inicio de sesión), salvo `POST /usuarios/login`. Los errores responden JSON con un campo `error`.

### usuarios (`:3003`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `POST /usuarios/login` | Público | Body `{correo, password}`. Devuelve los datos del usuario y su `token`. |
| `GET /usuarios`, `GET /usuarios/:id` | ADMIN | Consultar usuarios. |
| `POST /usuarios` | ADMIN | Crear usuario (`nombre, apellido, correo, telefono, password, rol`). |
| `PATCH /usuarios/:id` | ADMIN | Editar (solo los campos enviados). |
| `DELETE /usuarios/:id` | ADMIN | Eliminar. |

### productos (`:3001`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `GET /productos` | Con sesión | Todos los productos (incluye los agotados, con `disponible`). |
| `GET /productos/categoria/:categoria` | Con sesión | Por categoría. |
| `GET /productos/:id` | Con sesión | Un producto. |
| `POST /productos` | ADMIN | Crear. |
| `PATCH /productos/:id` | ADMIN | Editar campos sueltos (precio, `disponible`...). |
| `DELETE /productos/:id` | ADMIN | Eliminar. |

Campos: `nombre` (máx. 50), `descripcion`, `precio` (entero > 0), `imagen` (enlace), `categoria` y `disponible`.
Categorías válidas: `Perros`, `Perras`, `Desgranados/Salchipapa`, `Bebidas`, `Entradas`, `Postres`, `Domicilios`, `Extras`.

### ordenes (`:3002`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `GET /mesas` | Con sesión | Tablero: cada mesa con su orden abierta (si tiene). `?todas=1` incluye las desactivadas. |
| `GET /mesas/:numero` | Con sesión | Una mesa. |
| `PUT /mesas/cantidad` | ADMIN | Body `{cantidad}` (1 a 99). 409 si una mesa que se quita tiene pedido abierto. |
| `GET /ordenes` | Con sesión | Lista. Filtros: `?estado=PENDIENTE,LISTA`, `?estado_pago=`, `?mesa=`. |
| `GET /ordenes/:id` | Con sesión | Una orden con su detalle y tandas. |
| `POST /ordenes` | Con sesión | Crear. Body `{productos:[{producto_id, cantidad}], mesa?, paga_al_final?}`. |
| `POST /ordenes/:id/productos` | Con sesión | Agregar una tanda a una orden abierta. |
| `PATCH /ordenes/:id/estado` | Con sesión | Cambiar el estado (`{estado}`). |
| `PATCH /ordenes/:id/pago` | Con sesión | Lo usa facturación para marcar pagada (`{estado_pago, subtotal}`). |

### facturacion (`:3004`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `POST /facturas` | Con sesión + turno abierto | Cobrar. Body `{orden_id, propina?, pagos:[{metodo_pago, valor}]}` y header **`Idempotency-Key`** obligatorio. `metodo_pago`: `EFECTIVO`, `TARJETA` o `TRANSFERENCIA`. Sin turno abierto responde 409 con `codigo: "SIN_TURNO"`. |
| `GET /facturas`, `GET /facturas/:id` | Con sesión | Consultar facturas. |
| `GET /reportes/resumen?desde=&hasta=` | ADMIN | Ventas por rango (AAAA-MM-DD, máximo 366 días; sin fechas = hoy). |
| `GET /reportes/turno/:id` | Dueño del turno o ADMIN | Ventas de un turno (un cajero solo ve lo que cobró él). |
| `GET /reportes/mis-ventas` | Con sesión | Lo que cobró hoy quien consulta. |

Los reportes devuelven: `facturas`, `subtotal`, `propinas`, `total`, `por_metodo` (por cada método: `total`, `pagos` y `facturas`) y `lista` (hasta 500 facturas, cada una con sus `pagos` para poder filtrar por método).

### turnos (`:3005`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `GET /turnos/actual` | Con sesión | Mi turno abierto (o `null`). Lo usa facturación. |
| `GET /turnos/actual/cuadre` | Con sesión | Ventas del turno + efectivo esperado con y sin base + comprobantes. |
| `GET /turnos/apertura` | Con sesión | Cuánto debería haber al abrir (lo que dejó el último cierre). |
| `POST /turnos/abrir` | Con sesión | Body `{base_efectivo y/o conteo, nota?}`. 409 si ya tienes un turno abierto; 400 `NOTA_REQUERIDA` si la base no coincide y no hay nota. |
| `POST /turnos/cerrar` | Con sesión | Body `{conteo, incluye_base, deja_en_caja, datafono_total, notas?}`. `deja_en_caja` y `datafono_total` son obligatorios. |
| `GET/POST /turnos/actual/comprobantes` | Con sesión | Ver o anotar un comprobante (`{valor}`). |
| `DELETE /turnos/actual/comprobantes/:id` | Con sesión | Quitar uno. |
| `GET /turnos/mios` | Con sesión | Mis últimos turnos. |
| `GET /turnos/:id`, `GET /turnos/:id/comprobantes` | Dueño o ADMIN | Un turno y sus comprobantes. |
| `GET /turnos?desde=&hasta=&estado=` | ADMIN | Historial. |
| `POST /turnos/:id/cerrar` | ADMIN | Cerrar el turno de otro cajero (mismo body que cerrar). |

`conteo` es un objeto `{ "50000": 2, "2000": 3, ... }` con la cantidad de cada billete o moneda. Denominaciones válidas (pesos): 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100 y 50.

---

## Bases de datos y migraciones

Esquemas completos (se ejecutan solos con el volumen vacío): `databases/1_perrones.sql` (productos), `2_ordenes.sql`, `3_facturacion.sql`, `4_usuarios.sql` (incluye el admin inicial) y `5_turnos.sql`.

Si ya tienes datos, aplica solo las migraciones que falten, en orden, de `databases/migraciones/`. Cada una tiene su par `_revertir`. **Solo agregan** columnas o tablas; no borran datos.

| Migración | Qué agrega |
|---|---|
| 001 | Estados de la orden (`PENDIENTE`, `ENTREGADA`, `CANCELADA`) |
| 002 | Mesas, tandas, cuentas abiertas y estado `LISTA` |
| 003 | `productos.disponible` (agotado / disponible) |
| 004 | Servicio de turnos (base `turnos`) y `turno_id` / `usuario_id` en las facturas |
| 005 | Dinero que queda en caja, nota de apertura y tabla de comprobantes |
| 006 | `turnos.datafono_total` |

Cómo aplicar una migración en la base que está corriendo en Docker:

```bash
docker cp databases/migraciones/006_turnos_datafono.sql perrones_db:/tmp/006.sql
docker exec perrones_db sh -c "mysql -uroot -t < /tmp/006.sql"
```

Si una migración ya estaba aplicada, mostrará un error "Duplicate column": es inofensivo. Después reconstruye los servicios afectados, por ejemplo `docker compose up -d --build turnos frontend`.

---

## Pruebas y revisión de datos

En la carpeta `scripts/` (Windows PowerShell):

* **`verificar_flujo.ps1`**: prueba de punta a punta contra el sistema real en Docker (seguridad, órdenes, facturación, reintentos y peticiones simultáneas, mesas, panel de administración, turnos y coherencia de todos los datos). Pide la contraseña del admin y crea sus propios datos de prueba (incluido un producto temporal que luego borra). Con `-Limpiar` borra al final los datos de prueba que creó. **Nunca toca los productos reales.**

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\verificar_flujo.ps1 -Limpiar
  ```

* **`consistencia.sql`**: revisiones de solo lectura que deben devolver 0 filas (órdenes pagadas sin factura, facturas sin pagos que sumen, mesas con dos órdenes abiertas, turnos con cifras que no cuadran, etc.). Las últimas son informativas (por ejemplo, los cierres donde el datáfono o los comprobantes no cuadraron).

  ```bash
  docker exec -i perrones_db mysql -uroot -t < scripts/consistencia.sql
  ```

* **`limpiar_ordenes_viejas.sql`**: ordena órdenes viejas que quedaron abiertas (no borra nada).

---

## Desarrollo

Estructura:

```text
.
├── docker-compose.yml        # MySQL + los 5 servicios + frontend
├── .env.example              # JWT_SECRET y duración de la sesión
├── databases/                # esquemas (1 a 5) y migraciones/
├── scripts/                  # verificación y revisión de datos
├── usuarios/ productos/ ordenes/ facturacion/ turnos/
│   ├── Dockerfile
│   ├── .env.example
│   └── src/
│       ├── index.js
│       ├── controllers/      # rutas y reglas de negocio
│       ├── models/           # consultas a la base de datos
│       ├── middlewares/      # autenticación (token y roles)
│       └── utils/
└── frontend/                 # React + Vite + Tailwind
    └── src/
        ├── API/              # clientes de cada microservicio
        ├── components/       # pantallas (Mesas, Ordenes, PasarelaPago, Turno...)
        │   ├── admin/        # panel de administración
        │   └── turno/        # ventanas de abrir y cerrar turno
        ├── context/          # estado del turno compartido
        └── utils/
```

Correr un servicio sin Docker (necesitas MySQL con las bases ya creadas):

```bash
cd turnos
cp .env.example .env     # completa DB_*, JWT_SECRET (el mismo en todos) y las URLs de los otros servicios
npm install
npm run dev              # o: npm start
```

Frontend:

```bash
cd frontend
cp .env.example .env
npm install
npm run dev              # http://localhost:5173
npm run lint             # revisión de código
```

Notas para quien programe:

* El `middlewares/auth.js` es el mismo en los cinco servicios (valida el token y ofrece `requireRol("ADMIN")`). Los tokens se firman con una implementación propia de JWT HS256 usando `crypto`.
* Los montos son enteros en todas las capas; los servicios validan y rechazan decimales.
* En el frontend, las constantes y los hooks van en archivos `.js` aparte de los componentes (regla de `react-refresh`), y las cargas iniciales se hacen con `setTimeout(cargar, 0)` (regla de ESLint del proyecto).
* El estado del turno (abierto o cerrado) vive en `context/TurnoContext.js` y `TurnoProvider.jsx`; las funciones de `API/turnosApi.js` emiten el evento `turno-cambiado` para refrescar las pantallas.

---

## Limitaciones conocidas y pendientes

* El token se guarda en `localStorage` del navegador y al cerrar sesión no se invalida en el servidor (vence solo).
* No hay protección contra intentos repetidos de contraseña en el inicio de sesión.
* Un pedido solo se puede cancelar completo y sin pagar (no hay cancelar una línea o una tanda).
* Si un cobro cae justo entre la lectura del resumen y el cierre del turno, esa factura queda con el turno pero fuera de la foto del cierre (la revisión 13 de `consistencia.sql` lo detecta).
* Deshacer el pago de una cuenta ya cerrada falla si otra orden ya ocupó la mesa.
* Los comprobantes de transferencia guardan solo el valor, no la foto.
* Pendiente de decidir: el resto de la matriz de permisos del cajero.
* Ideas a futuro: retiros e ingresos de efectivo durante el turno, imprimir o exportar el cierre, comandas e impresión de tickets, inventario, anulaciones / nota crédito, subir imágenes de productos (hoy solo enlace), editar el nombre de cada mesa y factura electrónica ante la DIAN.

---

## Autor

Sebastián Becerra
