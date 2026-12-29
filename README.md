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
        +-----------+-----------+-----+-----+-------------+-----------+-----------+
        |           |           |           |             |           |
   usuarios      productos    ordenes    facturacion    turnos     inventario
     :3003         :3001       :3002        :3004        :3005        :3006
        |           |           |           |             |           |
        +-----------+-----------+-----+-----+-------------+-----------+
                                      |
                              MySQL 8 (:3306)
             usuarios / perrones / ordenes / facturacion / turnos / inventario
```

| Servicio | Puerto | Base de datos | Qué hace |
|---|---|---|---|
| `usuarios` | 3003 | `usuarios` | Inicio de sesión, usuarios y roles (ADMIN / CAJERO / MESERO). Emite el token. |
| `productos` | 3001 | `perrones` | Carta del restaurante: productos, precios, categorías y si están agotados. |
| `ordenes` | 3002 | `ordenes` | Pedidos, mesas, tandas y estados. |
| `facturacion` | 3004 | `facturacion` | Cobro (factura + pagos) y reportes de ventas. |
| `turnos` | 3005 | `turnos` | Apertura y cierre de caja, cuadre, comprobantes y datáfono. |
| `inventario` | 3006 | `inventario` | Insumos, recetas, compras, producción (bolsas), mermas, conteos y descuento al enviar un pedido a cocina. |
| `frontend` | 5173 | (ninguna) | Interfaz web para cajeros y administrador. |

**Cómo se hablan entre sí**

* Todos los servicios validan el mismo token (JWT HS256, firmado con `JWT_SECRET`) y se lo reenvían entre ellos cuando se llaman.
* Las acciones de `ordenes` que mueven dinero o estados (marcar pagado, anular, cambiar un producto ya cobrado) solo las acepta si vienen de `facturacion`, con una clave interna que el navegador no conoce (ver [Seguridad entre servicios](#seguridad-entre-servicios)).
* `ordenes` consulta a `productos` para tomar el nombre y el precio de cada producto (guarda una copia, así borrar un producto no daña pedidos ni facturas viejas).
* `facturacion` marca la orden como pagada en `ordenes` y, antes de cobrar, le pregunta a `turnos` si quien cobra tiene un turno abierto.
* `turnos` le pide a `facturacion` las ventas de un turno al cerrarlo.
* `ordenes` le pide a `inventario` (con la clave interna) que descuente los insumos de la receta al enviar un pedido o una tanda a cocina, y que los devuelva si se cancela antes de salir. Es un extra: si `inventario` no responde, el pedido se toma igual y solo queda un aviso `[INVENTARIO]` en el log de `ordenes`.
* Cada servicio tiene su propia base de datos dentro del mismo MySQL. No comparten tablas.

---

## Puesta en marcha

Requisitos: **Docker** y **Docker Compose**.

1. Copia las variables de entorno y completa los dos secretos:

   ```bash
   cp .env.example .env
   # genera un secreto largo y pégalo en JWT_SECRET (mínimo 32 caracteres):
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   # genera otro, distinto, para INTERNAL_KEY:
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   El `.env` está ignorado por git. `JWT_EXPIRES_IN` (por defecto `12h`) es el **tope de una sesión**: cada token dura solo 15 minutos (`TOKEN_DURACION`) y se renueva solo mientras la app está abierta, pero a las 12 horas hay que volver a iniciar sesión ([ver sesión y bloqueo de login](#sesión-y-bloqueo-de-login)). **`INTERNAL_KEY`** es una clave que solo conocen `facturacion`, `ordenes`, `turnos` e `inventario` (ver [más abajo](#seguridad-entre-servicios)); sin ella `docker compose` no arranca. Si ya tenías un `.env`, agrégale la línea `INTERNAL_KEY=...` antes de reconstruir.

2. (Opcional) **Aviso por correo cuando se bloquea una cuenta.** Sin esto el bloqueo funciona igual, pero nadie recibe el aviso (queda en el log de `usuarios`). Para activarlo:

   ```bash
   cd usuarios && npm install nodemailer && cd ..
   ```

   y completa en el `.env` `ALERTA_CORREO` (a dónde llega el aviso; varios separados por coma), `SMTP_HOST`, `SMTP_USER` y `SMTP_PASS`. Con Gmail: `SMTP_HOST=smtp.gmail.com` y en `SMTP_PASS` una **contraseña de aplicación** (se crea en la cuenta de Google con la verificación en dos pasos activada), no la contraseña normal. Más variables en `.env.example`.

3. Si quieres cambiar las URLs que usa el navegador, copia `frontend/.env.example` a `frontend/.env` (por defecto apuntan a `localhost` y los puertos de la tabla de arriba).

4. Levanta todo:

   ```bash
   docker compose up -d --build
   ```

5. Abre <http://localhost:5173> e inicia sesión. Si lo abres desde otro equipo o el celular (por ejemplo `http://192.168.1.20:5173`), agrega ese origen a `CORS_ORIGENES` en el `.env` y reconstruye los servicios (ver [Seguridad de la API](#seguridad-de-la-api)); sin eso el navegador bloquea las llamadas.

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
* **Mesa ocupada:** muestra el resumen por tandas (con el nombre de quien tomó cada una), las notas y las acciones (marcar lista, entregar, agregar más productos, cobrar, cancelar). El mesero ve lo mismo pero sin cobrar.
* **Venta sin número:** para ventas de mostrador (sin mesa).
* **Cuenta abierta:** el cliente en la mesa pide, come y paga al final. Se puede entregar antes de pagar.
* **Pedido que paga primero** (con ficha): no se entrega sin haber pagado.
* Una mesa puede crecer por **tandas**: a la misma cuenta se le agregan productos (tanda 2, 3...). Si ya estaba lista o entregada, vuelve a "pendiente" para que cocina vea lo nuevo.
* Los productos agotados no aparecen en la toma de pedido.
* Las notas tipo "sin cebolla" se guardan en el servidor, en cada línea del pedido: la cajera las ve (y la comanda las trae al reimprimir) aunque el pedido lo haya tomado un mesero desde otro equipo. Los pedidos anteriores a esta mejora siguen usando las notas que quedaron en el navegador de quien las escribió.

**Comanda para la cocina (ticket impreso)**

Cada pedido que se envía a cocina imprime solo su comanda, en rollo de **80 mm**: lugar en grande (*Mesa 4* o *Venta sin número*), código del pedido, tanda y hora, **quién tomó el pedido** ("Tomó: admin", con el nombre del usuario que tiene la sesión: el administrador o el cajero) y los productos de la tanda. Debajo de cada producto van sus extras (`+ Tocineta`) y lo que el cliente no quiere (`- Sin cebolla`).

* Se abre sola la ventana de impresión: al **dejar una cuenta abierta**, al **agregar una tanda** a una mesa, al **cobrar un pedido nuevo** (pagó primero o venta sin número) y al **cambiar un producto** en una venta pagada (sale solo el producto nuevo, que vuelve a preparación). Cobrar una cuenta que ya estaba abierta no imprime otra vez.
* Para **reimprimir**, en el panel de una mesa cada tanda tiene el botón "Imprimir comanda" (el ticket sale marcado REIMPRESION).
* La impresión la hace el navegador, no el servidor: si no hay impresora o se cancela la ventana, el pedido igual queda guardado. Para que imprima sin preguntar cada vez, abre Chrome con `--kiosk-printing` y deja la impresora de rollo como predeterminada.
* Las notas y el nombre de quien tomó el pedido salen del navegador donde se tomó (ver arriba); en otro equipo la reimpresión sale sin notas y sin nombre. En el ticket de un cambio de producto el nombre sale como "Cambio por: ..." (quien hizo el cambio).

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
* **Mis turnos de otros días** (al final de la pantalla): se eligen las fechas (últimos 7 días al abrir; atajos Hoy, Ayer, 7 y 30 días, o fechas a elección, **hasta 31 días seguidos**) y salen **tus turnos y tus ventas** de ese periodo: cuántos turnos, cuánto vendiste y cuántas facturas, con la lista de turnos; cada turno cerrado muestra su propio resultado (faltó o sobró tanto), sin sumar las diferencias de un turno con las de otro. Al tocar uno se abre su detalle ("Cuadre del cierre", "Resumen de ventas" y "Cancelaciones"; un turno que sigue abierto muestra lo vendido hasta ahora). "Ver todas las ventas de estas fechas" despliega las facturas del periodo con el filtro por método de pago y, si tienes turno abierto, el botón "Corregir" para pedir anulaciones, cambios o devoluciones. **Un cajero solo ve sus propios turnos y lo que él cobró**: el servidor toma el usuario de la sesión, así que no hay manera de pedir lo de otro.
* **El administrador**, en esa misma sección, ve los turnos y ventas **de todos los cajeros** y puede elegir uno en el selector "Cajero" (los meseros no aparecen porque no cobran). Un turno abierto de otro cajero se cierra desde Administración → Turnos.

### 6. Cerrar turno

**Menú → Cerrar turno.** Es un formulario corto de seis pasos; lo que no hace falta (gastos, notas) queda escondido tras un enlace "+ Agregar..." hasta que se necesita:

1. **Gastos y devoluciones.** Aparecen los **gastos** anotados (motivo, valor y método: efectivo, tarjeta o transferencia; con "+ Agregar un gasto" se anota otro en este mismo paso), las devoluciones que ya se entregaron en el turno (salen como gasto) y las **devoluciones aprobadas por entregar** (si no hay, no se muestra nada). Por cada una se responde: **"Ya la devolví"** (queda registrada en este turno y baja el efectivo esperado) o **"Aún no"** (el dinero queda **apartado en la caja** y lo entrega el cajero del siguiente turno). No se puede cerrar sin responder cada una.
2. **Cuenta el efectivo** de la caja con el panel de billetes y monedas. Se compara con lo esperado (base + ventas en efectivo − devoluciones y gastos en efectivo, o sin la base si desmarcas "mi conteo incluye la base") y muestra si cuadra, sobra o falta.
3. **¿Cuánto dejas en la caja?** Lo que quede se guarda y es lo que se espera al abrir el siguiente turno. El resto se retira. La sugerencia es la base más lo apartado para devoluciones por entregar; si dejas menos de lo apartado, avisa (no bloquea).
4. **Transferencias:** se anota el **valor de cada comprobante** (la foto queda en el celular del cajero). La suma se compara contra lo cobrado por transferencia, **solo por valor** (no por cantidad, porque un mismo pedido puede pagarse con dos transferencias). Un desplegable muestra las ventas por transferencia para encontrar la que falta. Los comprobantes no son obligatorios, **pero si hubo transferencias (ya sin lo devuelto) y no se anotó ningún comprobante, hay que escribir por qué** (se me olvidó, no llegaron...): aparece una caja ámbar en este paso y el botón de cerrar espera a que haya una razón de 3 letras o más. No se bloquea el cierre, pero la razón queda guardada y se ve en el cuadre, el detalle del turno y el ticket para quien revise. El ADMIN que cierra el turno de otro cajero también debe escribirla.
5. **Datáfono (obligatorio):** se escribe el **total** que dice el papel del datáfono (0 si no hubo ventas con tarjeta) y se compara contra lo cobrado con tarjeta en el sistema. Sin este dato no se puede cerrar el turno.
6. **Notas** opcionales ("+ Agregar una nota al cierre").

Las **cancelaciones no están en el cierre** (no cambian la caja y lo llenarían de información): se revisan en *Mi turno y ventas* ("Ver lo que se canceló en este turno"), en la pestaña **Cancelaciones** de un turno cerrado y en Administración → Anulaciones. Solo se muestra como valor lo que ya había salido de la cocina (pedido LISTA o ENTREGADA); lo que se canceló antes de salir aparece como "No alcanzó a salir", sin valor, y no suma como pérdida.

**El cierre se puede ir adelantando.** Lo que el cajero lleva contado y escrito se guarda solo **en el servidor, ligado al turno**: puede salir del cierre, seguir atendiendo y volver más tarde (incluso desde otro equipo) sin empezar de nuevo; en *Mi turno y ventas* aparece "Tienes un cierre empezado". Mientras el formulario está abierto, el cuadre se actualiza cada 15 segundos: si entra una venta nueva cambian los totales esperados pero lo escrito se conserva. El avance se borra al cerrar el turno ("Empezar de nuevo" también lo descarta).

**Gastos del turno.** Cuando sale un imprevisto y toca sacar dinero de la caja, se anota en **Menú → Gastos del turno** en el momento (motivo, valor y método de pago). Al cerrar ya están listos en el paso 1. Solo los gastos en **efectivo** bajan el efectivo esperado; los de tarjeta o transferencia quedan anotados. Cada gasto lleva además una **categoría** (proveedores, transporte, mantenimiento...) que se elige de una lista: viene propuesta "Otros", así casi nunca queda un gasto sin clasificar, y las estadísticas del administrador se agrupan por ella.

**Retiros e ingresos de efectivo.** Cuando el jefe retira plata de la caja (o trae para cambio) no es un gasto ni una venta: se anota en **Menú → Gastos y efectivo**, sección *Retiros e ingresos de efectivo* (o con el enlace "+ Anotar un retiro o ingreso de efectivo"), eligiendo **Retiro** o **Ingreso**, con **motivo obligatorio** y el valor. Un retiro baja el efectivo esperado y un ingreso lo sube; no entran en las estadísticas de ventas ni de gastos. Se ven en *Mi turno*, en el cuadre y en el cierre (paso 1, y el ticket impreso trae su sección), y el administrador los ve con su motivo y quién los anotó en el detalle de cada turno. Solo se pueden quitar mientras el turno sigue abierto; al cerrar quedan guardados en la foto del cierre.

Al terminar aparece el resumen del cierre, resaltando cuánto queda en la caja para el siguiente turno. Una diferencia en cualquier cuadre **no bloquea** el cierre: queda registrada para quien revise.

**Imprimir el cierre.** El resumen del cierre (el que sale al cerrar el turno y el de un turno cerrado en el historial, del cajero o del administrador) tiene el botón **"Imprimir cierre"**. Sale en rollo de **80 mm**, igual que la comanda (también se puede guardar como PDF desde la ventana de impresión), con: quién cerró y cuándo, apertura, ventas por método y total, cuadre del efectivo (esperado, contado y si sobra o falta), lo que se dejó y se retiró, datáfono contra lo cobrado con tarjeta, comprobantes de transferencia, gastos con su **desglose por categoría** (solo si la lista de gastos coincide con la guardada en el cierre) y devoluciones (estas dos últimas porque mueven el efectivo esperado), más la razón cuando no hubo comprobantes. No lleva líneas de firma (decisión de Sebastián). Su lista de gastos la toma de lo que ya cargó la pantalla; sin ella (o si después del cierre se quitó algún gasto) el ticket sale sin el desglose. Se arma con la foto guardada del cierre: no consulta nada al servidor y los turnos antiguos (sin datáfono, gastos o devoluciones) salen sin esas secciones.

**No se puede cerrar el turno mientras haya pedidos abiertos** (de cualquier cajero): mesas ocupadas, pedidos sin cobrar o cobrados que aún no se entregan, incluidos los de venta sin número. El formulario los lista arriba y deja resolverlos ahí mismo (marcar entregado, o cancelar con motivo si no se cobró); mientras haya alguno, el botón "Cerrar turno" queda bloqueado. Lo que se devolvió a clientes durante el turno ya viene descontado del efectivo esperado (devoluciones en efectivo) y del total que debe marcar el datáfono (devoluciones por tarjeta).

### 7. Administración (solo ADMIN)

En **Menú → Administración**:

* **Productos:** crear, editar, borrar, cambiar precio y marcar agotado / disponible.
* **Usuarios:** crear cajeros y administradores, editar y borrar.
* **Auditoría:** el registro de quién hizo qué y cuándo (cancelaciones, anulaciones, retiros de efectivo, cambios de rol, cierres de turno...), con filtros por fechas, persona, acción y texto. Solo se lee: ver [Auditoría](#auditoría-quién-hizo-qué-y-cuándo).
* **Mesas:** cambiar la cantidad de mesas (de 1 a 99). No deja quitar una mesa que tenga un pedido abierto.
* **Turnos:** historial por fechas y estado, con la marca de "base distinta" en las aperturas y lo que dejó cada turno en caja. Al abrir un turno se ve su cuadre y su resumen de ventas con filtro. También puede **cerrar el turno de otro cajero** (por ejemplo, si se fue sin cerrarlo).
* **Ventas y gastos:** una sola sección con cuatro pestañas y un selector de fechas (hoy, ayer, últimos 7 días, este mes, mes pasado o fechas a elección) que se conserva al cambiar de pestaña.
  * **Ventas y gastos** (el comparativo): tarjetas de ventas, gastos, lo que queda y facturas (cada una comparada con el periodo anterior del mismo largo); la gráfica **Ventas contra gastos por día** (una barra de ventas junto a una barra de gastos partida en variables y fijos; con el botón "Por semana" se juntan los días, y con más de 31 días solo se ofrece por semana); **Lo que va quedando** (ventas menos gastos, sumado día a día); **Ventas por método de pago**; fijos contra variables; **gastos por categoría** con qué parte de las ventas se lleva cada una; y, plegadas, la tabla día por día, la lista de gastos variables anotados (los de los turnos y las compras de inventario; las de fuera de la caja salen como "Fuera de caja" y el administrador puede quitarlas) y los gastos fijos que cuentan en el periodo. "Ventas" aquí es lo vendido **sin propinas y menos lo devuelto a clientes** ese día; "lo que queda" es aproximado (cuenta las compras de inventario que se anotaron con su valor, pero no el costo de los insumos que ya había ni lo que se paga fuera del sistema).
  * **Más vendidos:** el ranking de productos del mismo rango: por unidades vendidas (con su porcentaje), por dinero y por **ganancia** (venta menos el costo de la receta, solo para los productos que ya tienen receta en el inventario; si el inventario no responde esa vista simplemente no aparece). Dentro de "Los que casi no se venden" salen también los productos que no se vendieron ni una vez, para decidir si se quitan del menú. Solo cuenta lo ya cobrado (no lo anulado ni lo cancelado) y toma como fecha el día en que se tomó el pedido.
  * **Gastos fijos:** arriendo, nómina, servicios... se crean una vez (nombre, valor, cada mes o cada semana, categoría y desde cuándo) y los reportes los reparten **por días** (un mes completo suma exactamente su valor, y un periodo corto cuenta solo la parte que le toca); no tocan la caja de ningún turno. "Cambiar valor" rige desde una fecha **sin reescribir el pasado** (el gasto anterior termina el día anterior y nace otro con el valor nuevo), "Terminar" lo deja de contar después de un día y "Borrar" (dentro de Editar) es solo para los creados por error.
  * **Categorías:** la lista con que los cajeros clasifican los gastos del turno; no se borran, se desactivan (los gastos viejos conservan la suya), y crear una que estaba desactivada la reactiva.
  * Las ventas de **un cajero o de un turno** ya no se consultan aquí sino en **Mi turno y ventas** (ver el punto 5).

El menú también tiene **Cerrar sesión** en la parte de abajo.

### 8. Inventario (cajero y administrador)

**Menú → Inventario** lleva la cuenta de lo que hay en la cocina. El mesero no entra. Tiene tres pestañas: **Existencias**, **Producciones** y **Recetas**.

* **Insumos.** Cada cosa que se cuenta es un insumo: *Carne cruda* (kg), *Bolsa de carne 150 g* (bolsa), *Pan* (unidad)... Se crean con **Nuevo insumo** (nombre, unidad y, si quieres, "avisar cuando quede menos de"). Pueden ser **comprados** o **producidos en la cocina** (lo que sale de transformar otro insumo). El cajero también puede crearlos y cambiar su nombre o su mínimo; la unidad no se cambia cuando ya tiene movimientos.
* **Editar y eliminar.** En **Existencias**, el botón **Editar** de cada insumo cambia su nombre y su "avisar cuando quede menos de"; la **unidad** solo se puede cambiar mientras el insumo no tenga movimientos (si no, las cantidades ya anotadas cambiarían de significado), y lo que *hay* se corrige con un conteo, no desde ahí. Dentro de Editar está **Eliminar este insumo**, con confirmación: si el insumo **nunca se usó** se borra del todo (para los creados por error); si **ya tiene historial** (compras, mermas, producciones o pedidos) no se borra sino que se **archiva**: sale de las existencias, de los conteos y de las listas para producir, pero su historial y sus costos se conservan, y se restaura desde **Ver archivados** (debajo de la tabla). Un insumo que **está en alguna receta** no se puede eliminar: avisa en cuántas recetas está para quitarlo de ahí primero. El nombre de un insumo archivado sigue ocupado: si intentas crear otro igual, el aviso dice que lo restaures.
* **Dar ingreso (compra).** Cuando llega mercancía se anota cuánto llegó, **cómo se pagó** y **cuánto se pagó en total**. Con el valor el sistema calcula el costo por unidad (promedio ponderado: si compras a otro precio, el costo se promedia con lo que ya había) y **la compra queda anotada sola como gasto**, con la categoría "Proveedores e insumos" y un motivo como "Compra de inventario: 10 kg de Carne cruda":
  * **Efectivo de la caja** (lo normal): gasto de tu turno abierto en efectivo; baja el efectivo esperado igual que cualquier gasto del turno.
  * **Tarjeta** o **Transferencia**: gasto de tu turno con ese método; no cambia el efectivo de la caja.
  * **No salió de la caja** (lo pagó el jefe, ya venía pago): el valor es **opcional**. Si lo sabes, ponlo: cuenta como gasto variable **sin turno** (aparece en Ventas y gastos, fuera de caja, y no toca el cuadre de ningún turno) y entra al costo promedio. Si lo dejas vacío (por ejemplo un regalo) sube lo que hay, el costo del insumo **no cambia** (no se pone 0, que lo bajaría) y no se anota ningún gasto.
  * **Sin turno abierto** el ingreso se permite igual y la ventana lo avisa, pero el valor es obligatorio para que la compra no se pierda de los gastos: queda como gasto sin turno. Si el servicio de turnos no responde, la entrada queda registrada y sale un aviso para anotar el gasto a mano.
  * Si una compra con valor se anotó mal, el administrador puede **quitar** los gastos sin turno desde Ventas y gastos → "Ver los gastos variables anotados" (los de un turno se quitan desde ese turno).
* **Anular un ingreso.** Si un ingreso se digitó mal o la mercancía no llegó, en **Historial** del insumo el ingreso trae el botón **Anular**: pide un **motivo obligatorio** (mínimo 3 letras), resta del inventario lo que había entrado (con el costo promedio de antes) y **quita el gasto** de esa compra. El ingreso no se borra: queda tachado y marcado *Anulado* con quién lo anuló y por qué, y aparece el movimiento "Ingreso anulado". El **administrador** puede anular cualquier ingreso; el **cajero** solo uno que dio él mismo mientras sigue abierto el turno en que lo dio (el resto se lo pide al administrador). No se puede anular si ya se usó parte de esa mercancía (ahí se registra una merma). Si el gasto era de un turno **que ya cerró**, el gasto se quita igual pero el cierre de ese turno queda como estaba (sus totales guardados no cambian). Si el servicio de turnos no responde, el ingreso queda anulado y sale un aviso para quitar el gasto a mano.
* **Producir.** Es el paso de transformar: por ejemplo, llegaron 10 kg de carne, se porcionan y salen 60 bolsas. En *Producir* se elige lo que se gasta (10 kg de carne cruda) y lo que se produce (60 bolsas de carne); la carne baja y las bolsas suben. Si dices cuánto pesa cada bolsa (0,15 kg), el sistema calcula **cuánto se perdió al porcionar** (en el ejemplo, 1 kg). El costo de lo gastado pasa a las bolsas (queda el costo por bolsa). No deja gastar más de lo que hay.
* **Merma.** Lo que se daña, se cae o se regala, con su motivo. Tampoco puede ser más de lo que hay.
* **Contar inventario.** Se escribe lo que realmente hay de los insumos que se quieran contar (los demás no se tocan); al guardar, el inventario se ajusta a lo contado y la diferencia queda anotada con el nombre de quien contó.
* **Historial** de cada insumo: cada entrada y salida con fecha, cantidad, cuánto quedó y quién la hizo.
* **Recetas.** En la pestaña *Recetas* se elige cada producto del menú y se dice cuánto gasta **una** unidad (hamburguesa = 1 bolsa de carne + 1 pan). Con los costos de las compras, la pantalla muestra el **costo de cada plato y su ganancia**. Un producto sin receta simplemente no descuenta nada.
* **Descuento automático.** Cuando un pedido (o una tanda) se envía a cocina, se descuentan los insumos de las recetas de sus productos. **Nunca se bloquea la venta por falta de existencias**: el insumo puede quedar en cero o en negativo, y solo se avisa (franja amarilla en la pantalla, y un número rojo en el botón *Menú* con cuántos insumos están agotados o bajos). Si el conteo no coincide con la realidad, se corrige con un conteo físico. Si se cancela un producto o un pedido **antes de que salga de cocina** (sigue en preparación y es la última tanda), sus insumos **vuelven** al inventario; si ya estaba listo o entregado, se da por gastado. El cambio de un producto descuenta el nuevo y devuelve el anterior solo si aún estaba en preparación. Las devoluciones y anulaciones de ventas ya cobradas **no** devuelven insumos (el plato ya se preparó).

### 9. Cancelar, anular y devolver

Toda cancelación exige un **motivo escrito** (entre 5 y 255 letras) que el administrador puede revisar después.

* **Cancelar un pedido sin cobrar:** botón "Cancelar pedido" en el panel de la mesa (pide el motivo). Solo si tiene una tanda; con varias, se cancela producto por producto.
* **Cancelar un producto:** en el panel de la mesa, cada línea tiene un botón rojo. Funciona **aunque el producto ya se haya entregado** (salió un pelo, vino dañado...). Si el pedido **no está pagado**, se cancela al instante, el total baja y el motivo queda guardado. Si ya estaba **pagado**, el mismo botón envía una **solicitud de devolución** (también está en la pantalla Entregas).
* **Anular o corregir una venta ya cobrada:** en **Mi turno y ventas**, el botón "Anular / devolver" de cada venta permite pedir una *anulación completa*, una *devolución de producto* o un *cambio de método de pago* (se cobró en efectivo pero fue transferencia, por ejemplo). Nada cambia hasta que el administrador responde.
* **El administrador** aprueba (con el valor a devolver y una nota) o rechaza (con la razón) en **Menú → Administración → Anulaciones**, que también tiene el historial y la lista de **cancelaciones con su motivo, quién las hizo y cuánto valían**. El menú muestra un número rojo con lo que espera respuesta.
* **Devolver el dinero:** cuando se aprueba, el cajero le entrega el dinero al cliente y pulsa **"Ya devolví el dinero"** en *Mis solicitudes* (elige si fue en efectivo, tarjeta o transferencia). Recién ahí se descuenta del cuadre del turno en el que está trabajando. Un turno ya cerrado nunca se modifica.
* Una venta anulada **sigue contando como venta de su turno** original (aparece marcada ANULADA) y su pedido no se vuelve a cobrar. Una venta solo puede tener una solicitud pendiente a la vez.

**Cambiar un producto por otro en una venta ya cobrada**

Si el cliente pide otra cosa después de pagar, el **cajero lo resuelve al instante, sin esperar al administrador**: en **Mi turno y ventas** pulsa **"Corregir"** (la primera opción es *Cambiar un producto por otro*), o el botón de cambio que tiene cada línea en **Entregas** y en el panel de una mesa pagada.

1. Elige la línea y cuántas unidades cambia, busca el producto nuevo (los agotados no se pueden elegir) y escribe el motivo (mínimo 5 letras).
2. El sistema calcula la diferencia con el precio actual de cada producto:
   * **El nuevo cuesta más:** se **cobra el excedente en el momento** (efectivo por defecto, o tarjeta / transferencia). Entra como venta del turno actual.
   * **El nuevo cuesta menos:** se **entrega la diferencia en el momento** (efectivo por defecto, o tarjeta / transferencia). Queda registrada como ya devuelta en el turno actual y baja el efectivo esperado (o lo que debe marcar el datáfono).
   * **Mismo precio:** solo se cambia, sin dinero.
3. **Cocina:** el pedido se corrige (sale el producto viejo, entra el nuevo en una tanda nueva) y vuelve a **preparación**; sigue marcado como pagado. Hay que entregarlo otra vez; **mientras no se entregue cuenta como pedido abierto** y no deja cerrar el turno.
4. El **administrador** no aprueba nada, pero lo ve todo: pestaña **Cambios de producto** en *Administración → Anulaciones* (quién, cuándo, qué por qué, motivo, diferencia y método), y cada venta con cambios aparece marcada **"Con cambio"** en el resumen.

Reglas: necesita turno abierto; un cajero solo cambia en ventas que cobró él (el administrador, en cualquiera); la venta debe estar emitida (no anulada) y sin solicitud pendiente; no se puede cambiar una línea que ya tiene una devolución parcial aprobada. Si se repite el mismo envío (doble clic, mala conexión) no se cobra dos veces: cada cambio lleva una `referencia` única. Una anulación o devolución posterior ya cuenta lo que sumaron o restaron los cambios.

---

## Roles y permisos

Todas las rutas (menos el inicio de sesión) exigen un token válido. Hay tres roles (ADMIN, CAJERO y MESERO; el mesero se explica debajo de la tabla):

| Acción | CAJERO | ADMIN |
|---|:---:|:---:|
| Ver productos y tablero de mesas | Sí | Sí |
| Tomar pedidos, agregar tandas, cambiar estados, cancelar | Sí | Sí |
| Cobrar (con turno abierto) | Sí | Sí |
| Cancelar un producto o pedido sin cobrar (con motivo) | Sí | Sí |
| Pedir anulación, devolución o cambio de método sobre ventas que cobró él | Sí | Sí |
| Cambiar un producto por otro en una venta ya cobrada (cobrando el excedente o entregando la diferencia, sin aprobación) | Sí, solo en lo que cobró él | Sí |
| Aprobar o rechazar solicitudes, ver el historial de cancelaciones | No | Sí |
| Abrir / cerrar su propio turno, anotar comprobantes y gastos | Sí | Sí |
| Entregar una devolución aprobada (con turno abierto, aunque la haya pedido otro cajero) | Sí | Sí |
| Ver sus propias ventas (turno, día y turnos pasados) | Sí | Sí |
| Ver facturas de otros cajeros | No | Sí |
| Crear, editar o borrar productos | No | Sí |
| Gestionar usuarios y desbloquear cuentas bloqueadas | No | Sí |
| Ver estadísticas de gastos, crear gastos fijos, administrar categorías y ver los productos más vendidos | No | Sí |
| Elegir la categoría al anotar un gasto del turno | Sí | Sí |
| Cambiar la cantidad de mesas | No | Sí |
| Ver el registro de auditoría (quién hizo qué) | No | Sí |
| Resumen de ventas general por fechas | No | Sí |
| Historial de turnos de todos y cerrar el turno de otro | No | Sí |

**El mesero** (rol `MESERO`, se crea en Administración → Usuarios) es para quien solo atiende las mesas. Puede ver el tablero, **tomar pedidos de mesa a cuenta abierta**, agregar tandas, marcar lista o entregada, y cancelar productos o pedidos que **aún no se han pagado** (con motivo). **No** cobra, no abre turno ni ve ventas, facturas, solicitudes o cancelaciones de caja, y no hace ventas sin mesa ni pedidos que se pagan primero (eso lo hace el cajero). Su pantalla solo muestra Mesas y el menú trae solo "Cerrar sesión". Todo esto se aplica en el servidor: `facturacion` y `turnos` rechazan con 403 a cualquier rol que no sea ADMIN o CAJERO. Cualquier mesero puede agregar productos a cualquier mesa (así se cubren entre ellos); cada pedido y cada tanda guardan el nombre de quien la tomó. **Solo puede tomar pedidos (o agregar tandas) mientras haya un turno de caja abierto** (de cualquier cajero o del administrador): si nadie tiene la caja abierta, el servidor responde 409 (`SIN_TURNO`) y el tablero muestra un aviso. Marcar lista, entregar y cancelar no dependen del turno. Si el servicio de turnos no responde, tampoco se toman pedidos (503): mejor eso que tomar pedidos que nadie puede cobrar.

### Seguridad entre servicios

Que un botón no aparezca en la pantalla no basta: cualquiera con una sesión puede abrir la consola del navegador y llamar a un servicio directamente. Por eso las reglas se aplican en el servidor, y las acciones que mueven dinero tienen una protección extra:

* `PATCH /ordenes/:id/pago` (marcar un pedido como pagado), `POST /ordenes/:id/anular` y `POST /ordenes/:id/cambiar-producto` **solo las acepta `ordenes` si traen la clave interna** (`INTERNAL_KEY`, encabezado `X-Clave-Interna`). Esa clave la tienen `facturacion` y `ordenes`, el navegador no. Así un pedido solo se marca pagado cuando facturación creó la factura, y un producto cobrado solo se cambia pasando por el cobro del excedente o la devolución de la diferencia. Sin la clave (o con otra), responde 403, incluso con un token de ADMIN; si el servidor no la tiene configurada, rechaza todo.
* Un cajero solo ve las facturas que cobró él (`GET /facturas`, `GET /facturas/:id`); el ADMIN ve todas.
* Cancelar productos o pedidos que no se han pagado ya se rechaza en el servidor si el pedido está pagado (hay que pasar por una solicitud de devolución).
* `POST /inventario/consumos` (descontar o devolver insumos) tampoco la acepta `inventario` sin la clave interna: solo la llama `ordenes`. El resto del inventario es de ADMIN y CAJERO.
* `POST /gastos/de-compra` (anotar una compra de inventario como gasto) solo la acepta `turnos` con la clave interna: la llama `inventario` al dar ingreso, reenviando la sesión de quien lo dio. Para eso `inventario` necesita `TURNOS_URL` (ya viene en `docker-compose.yml`).
* Para cambiar la clave: edita `INTERNAL_KEY` en el `.env` y reconstruye los servicios que la usan (`docker compose up -d --build usuarios productos ordenes facturacion turnos inventario`; `usuarios` y `productos` también la necesitan desde la auditoría). Usa una distinta de `JWT_SECRET`.

Un administrador no puede borrarse a sí mismo ni quitarse el rol de ADMIN (así siempre queda al menos uno).

### Seguridad de la API

Todos los servicios pasan por el mismo filtro (`*/src/middlewares/seguridad.js`) antes de llegar a cualquier ruta:

* **CORS por lista:** solo los orígenes de `CORS_ORIGENES` pueden llamar a la API desde un navegador (por defecto, el frontend de desarrollo `http://localhost:5173` y `http://127.0.0.1:5173`). Si abres el sistema desde otro equipo o el celular por la IP del PC (por ejemplo `http://192.168.1.20:5173`), agrega ese origen al `.env`: `CORS_ORIGENES=http://localhost:5173,http://192.168.1.20:5173`. Las llamadas entre servicios y las herramientas como `curl` no llevan origen y pasan igual (la protección real sigue siendo el token).
* **Cabeceras de seguridad (helmet):** no se anuncia con qué está hecha la API (sin `X-Powered-By`), se evita que el navegador "adivine" el tipo de archivo y se bloquea el uso de la API dentro de marcos de otras páginas.
* **Límite de peticiones por IP:** `LIMITE_PETICIONES` por minuto en cada servicio (por defecto 1000, `0` lo apaga) y `LIMITE_LOGIN` (por defecto 30) solo para iniciar sesión, además del bloqueo por correo. Al pasarse responde `429` con `Retry-After`. Las llamadas entre servicios (con la clave interna) no cuentan. El contador vive en memoria de cada servicio: si el servicio se reinicia, empieza de cero. Detrás de un proxy hay que poner `TRUST_PROXY=1`, o todas las peticiones parecerían venir de la IP del proxy.
* **Errores sin detalles:** un JSON mal escrito responde `400` en JSON, un cuerpo enorme `413`, una ruta que no existe `404` en JSON y cualquier fallo inesperado `500` "Error interno del servidor": nunca se manda la traza ni el texto del error de la base al navegador (queda solo en el log del servidor).
* **MySQL solo en este equipo:** el puerto 3306 se publica en `127.0.0.1`, así que nadie de la red del restaurante puede conectarse a la base. Los servicios la usan por la red interna de Docker. Para mirarla con un programa de escritorio (por ejemplo DBeaver) sigue sirviendo `localhost:3306`.

### Auditoría (quién hizo qué y cuándo)

Cada acción delicada deja una línea en la tabla `usuarios.auditoria`: la fecha, **quién** (nombre, rol y IP), **qué** (un código como `PEDIDO_CANCELADO`), sobre qué (entidad e id) y un detalle en texto legible ("2 unidad(es) del detalle 15. Motivo: el cliente se arrepintió"). Hay 42 acciones en siete grupos:

| Grupo | Acciones que se anotan |
|---|---|
| Sesión y usuarios | inicio de sesión, cuenta bloqueada, usuario creado / editado (cambio de rol y "se cambió la contraseña", sin guardar la contraseña) / eliminado / desbloqueado |
| Pedidos | pedido cancelado, producto cancelado, cantidad de mesas cambiada |
| Anulaciones y devoluciones | solicitud creada / aprobada / rechazada, devolución entregada, cambio de producto |
| Turnos | turno abierto y cerrado (incluye "lo cerró el administrador") |
| Efectivo y gastos | retiro o ingreso de efectivo (registrado / eliminado), comprobante eliminado, gasto registrado / eliminado, categorías y gastos fijos (creado, editado, cambio de valor, terminado, eliminado) |
| Inventario | insumo creado / editado / eliminado / archivado, ingreso (registrado / anulado), merma, producción, conteo, receta guardada |
| Productos | producto creado, editado (con el precio anterior y el nuevo) y eliminado |

Se consulta en **Menú → Administración → Auditoría** (solo ADMIN): filtros por fechas, persona, acción y texto del detalle, de 50 en 50, de lo más nuevo a lo más viejo. Las acciones más delicadas (cancelar, borrar, aprobar una devolución, tocar usuarios o retiros de efectivo, cuentas bloqueadas) salen con un punto ámbar.

* **Solo se agrega.** La aplicación no tiene ninguna ruta para editar o borrar una línea (`PATCH` y `DELETE` sobre `/auditoria` no existen) y no se borra con el tiempo. Quien tenga acceso directo a la base de datos sí podría modificarla: para este tipo de control se complementa con los respaldos.
* **La persona sale del token, no de lo que mande el cliente.** Los servicios anotan reenviando la sesión de quien hizo la acción, y `POST /auditoria` solo lo acepta con la clave interna: desde el navegador nadie puede anotar ni inventar una línea.
* **Es de mejor esfuerzo:** cada servicio manda la anotación a `usuarios` sin hacer esperar a quien opera, y reintenta una vez si falla por red. Si `usuarios` estuviera caído justo en ese momento, esa línea se pierde (la acción en sí sí se hizo). A cambio, un fallo de la auditoría nunca bloquea una venta ni un cierre.

### Sesión y bloqueo de login

* **Bloqueo por intentos fallidos:** a los **5 intentos fallidos** seguidos con un mismo correo la cuenta se bloquea **30 minutos** (`LOGIN_MAX_INTENTOS`, `LOGIN_BLOQUEO_MINUTOS`). Mientras dura el bloqueo ni la clave correcta entra: el servidor responde `429` con el tiempo que falta. Un correo que no existe se bloquea igual y con los mismos mensajes, así nadie puede averiguar qué correos están registrados. Al entrar bien, el contador vuelve a cero.
* **Aviso:** al bloquearse una cuenta se manda **un correo** a `ALERTA_CORREO` (correo intentado, si es un usuario real, intentos, hasta qué hora y desde qué IP). Si hay muchos bloqueos seguidos se manda un correo cada 5 minutos como máximo (`ALERTA_SEGUNDOS_ENTRE_AVISOS`) y el siguiente cuenta los que se omitieron. Siempre queda además una línea `[SEGURIDAD]` en el log de `usuarios`.
* **Desbloquear:** el ADMIN lo hace desde Administración → Usuarios (el usuario aparece con "Bloqueado · N min" y un botón con candado abierto). Cambiarle la contraseña también quita el bloqueo.
* **Sesión corta que se renueva sola:** el token dura 15 minutos y la pantalla pide uno nuevo cuando faltan 5, mientras se usa (también al volver a la pestaña). En cada renovación el servidor vuelve a leer el usuario, así que un usuario eliminado o con otro rol queda fuera o cambia de rol en minutos. Una sesión dura como máximo 12 horas (`JWT_EXPIRES_IN`). Si el equipo estuvo dormido o sin conexión más de 15 minutos, hay que iniciar sesión otra vez.
* **Cerrar sesión de verdad:** cada inicio de sesión queda registrado en la tabla `usuarios.sesiones`; cerrar sesión la revoca y ese token deja de renovar. Cambiar la contraseña de un usuario cierra sus otras sesiones (la de quien hace el cambio sigue). Por eso los tokens anteriores a esta versión ya no sirven: todos inician sesión una vez más después de actualizar.

---

## Reglas de negocio

**Pedidos**

* Estado del pedido: `PENDIENTE`, `LISTA`, `ENTREGADA` o `CANCELADA`. `ENTREGADA` y `CANCELADA` son finales; `LISTA` puede volver a `PENDIENTE` si se agregan productos.
* Estado de pago: `PENDIENTE` o `PAGADA`.
* Una mesa solo puede tener **una orden abierta** a la vez (lo garantiza la base de datos). Se libera cuando la orden queda entregada y pagada, o cancelada.
* Un pedido completo solo se cancela si no está pagado y tiene una sola tanda. Con varias tandas se cancela producto por producto.
* Cualquier cancelación exige motivo (5 a 255 letras) y queda registrada en `ordenes.cancelaciones` (tipo `ORDEN` o `PRODUCTO`).
* Un pedido **anulado** queda `CANCELADA` y `PAGADA` (así se distingue de uno cancelado sin cobrar): no se vuelve a cobrar y libera la mesa.
* No se puede pedir un producto agotado.

**Cobro**

* Factura, pagos y clave de idempotencia se guardan en una sola transacción. Una orden solo se factura una vez.
* El total cobrado se compara con el de la orden en el momento exacto de pagar (candado del total).
* Si algo falla después de marcar la orden como pagada, el sistema deshace el pago; si no pudiera, deja un mensaje `[CRITICO]` en el log y la revisión de consistencia lo detecta.
* Cada factura guarda el turno y el usuario que la cobró.

**Anulaciones y devoluciones**

* Cancelar un producto de un pedido sin pagar es inmediato; sobre un pedido pagado pasa por solicitud (`DEVOLUCION_PARCIAL`) con aprobación del administrador.
* Tipos de solicitud: `ANULACION`, `CAMBIO_METODO` y `DEVOLUCION_PARCIAL`. Las facturas nunca se borran: una anulada pasa a `ANULADA` y sigue sumando como venta de su turno original.
* Una factura tiene como máximo una solicitud `PENDIENTE`. El valor a devolver no puede superar lo cobrado (menos devoluciones parciales ya aprobadas).
* Un cajero solo pide sobre lo que cobró él; solo el ADMIN aprueba o rechaza (el rechazo exige razón).
* La devolución se cuenta en el turno donde el cajero confirma "Ya devolví el dinero" (necesita turno abierto). Efectivo devuelto baja el efectivo esperado; tarjeta devuelta baja lo que debe marcar el datáfono; transferencia queda informativa.
* Un cambio de método solo corrige el cuadre si la venta es de un turno que sigue abierto; si el turno ya cerró, queda como nota aprobada y el cierre no cambia.

**Cambio de producto en una venta pagada**

* Tabla `facturacion.cambios` (una fila por cambio: factura, orden, turno, cajero, motivo, `detalle` en JSON, `valor_excedente` o `valor_devuelto`, método) y `ordenes.cambios_producto` (la corrección de la orden). Ambas comparten la `referencia` única, que además hace el envío idempotente. Las facturas no se modifican: `facturas.total` sigue siendo lo que se cobró al principio.
* El excedente cuenta como venta (y por método) del turno **donde se cobra el cambio**; la diferencia entregada cuenta como devolución de ese mismo turno. Si el turno ya cerró, nunca se toca. `por_metodo`, `total` y `devoluciones` de los reportes ya los incluyen; en `devoluciones.lista` la diferencia aparece con `tipo: "CAMBIO_PRODUCTO"` y el bloque `cambios {cantidad, excedente, devuelto, lista}` los detalla. El servicio de turnos no cambió: sigue leyendo el reporte de facturación.
* Neto de cambios de una factura = suma de excedentes − suma de diferencias entregadas. Se tiene en cuenta en el máximo que se puede anular y en el límite de una devolución parcial.
* Orden de operaciones: facturación bloquea la factura, valida, pide el cambio a ordenes (que lo hace en una transacción y devuelve el pedido a `PENDIENTE` conservando `PAGADA`) y luego guarda el registro. Si ese último guardado fallara, queda un aviso `[CRITICO]` con la referencia en el log de facturacion y la revisión 36 de `consistencia.sql` lo detecta.

**Turnos**

* Una caja por cajero. Sin turno abierto no se puede cobrar (tampoco el ADMIN).
* Efectivo esperado = ventas en efectivo (+ la base, si el conteo la incluye). Diferencia = contado − esperado.
* El cierre guarda una "foto" de todas las cifras (ventas por método, esperado, contado, diferencia, lo que se dejó y se retiró, comprobantes y total del datáfono), así el historial no cambia aunque después se edite algo.
* El cierre se hace una sola vez: si dos cierres llegan a la vez, solo uno gana.
* No se cierra un turno si hay pedidos abiertos de cualquiera (`409` con `codigo: "PEDIDOS_ABIERTOS"` y la lista). Pedido abierto = no cancelado y no (entregado y pagado).
* Efectivo esperado = ventas en efectivo (+ la base, si el conteo la incluye) − efectivo devuelto a clientes − gastos en efectivo del turno. Los gastos con tarjeta o transferencia no cambian la caja.
* Una devolución aprobada y sin entregar **no baja** el esperado: el dinero sigue en la caja, apartado. Se resta en el turno donde un cajero confirma que la entregó (cualquier cajero con turno abierto puede hacerlo) y ahí cuenta como gasto de ese turno. La foto del cierre guarda cuánto quedó apartado (`devoluciones_apartadas`).
* El avance del cierre (`borrador_cierre`) queda en el turno y se borra al cerrarlo. La foto guarda también los gastos por método y cuántos fueron.
* El total del datáfono es obligatorio para cerrar. Los comprobantes y las notas no, salvo que hubo transferencias y ningún comprobante: ahí se exige una razón (`comprobantes_nota`).

---

## API de cada servicio

Todas las peticiones llevan `Authorization: Bearer <token>` (el token lo entrega el inicio de sesión), salvo `POST /usuarios/login`. Los errores responden JSON con un campo `error`.

### usuarios (`:3003`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `POST /usuarios/login` | Público | Body `{correo, password}`. Devuelve los datos del usuario y su `token` (15 minutos). Tras 5 fallos seguidos responde `429` (cabecera `Retry-After`) durante 30 minutos. |
| `POST /usuarios/renovar` | Con sesión | Devuelve un `token` nuevo (y `nombre`, `correo`, `rol` actuales). `401` si la sesión se cerró, venció (12 h) o el usuario ya no existe. |
| `POST /usuarios/logout` | Con sesión | Revoca la sesión del token. |
| `POST /usuarios/:id/desbloquear` | ADMIN | Quita el bloqueo por intentos fallidos. |
| `GET /usuarios`, `GET /usuarios/:id` | ADMIN | Consultar usuarios. |
| `POST /usuarios` | ADMIN | Crear usuario (`nombre, apellido, correo, telefono, password, rol`). |
| `PATCH /usuarios/:id` | ADMIN | Editar (solo los campos enviados). |
| `DELETE /usuarios/:id` | ADMIN | Eliminar. |
| `GET /auditoria` | ADMIN | El registro de auditoría. Filtros: `desde`, `hasta` (AAAA-MM-DD), `usuario_id`, `accion` (en mayúsculas, como `TURNO_CERRADO`), `servicio`, `q` (texto del detalle), `pagina` y `limite` (1 a 200, por defecto 50). Devuelve `{total, pagina, limite, paginas, lista}`, lo más nuevo primero. |
| `POST /auditoria` | Solo entre servicios (clave interna) | La usan los otros servicios para anotar. La persona se toma del token reenviado, no del cuerpo. No hay `PATCH` ni `DELETE`. |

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
| `GET /turno-abierto` | Con sesión | `{abierto}`: si hay algún turno de caja abierto (se lo pregunta a turnos). Lo usa el tablero del mesero. |
| `GET /reportes/productos?desde=&hasta=` | ADMIN | Productos vendidos por rango (AAAA-MM-DD, máximo 366 días; sin fechas = hoy): `{desde, hasta, ordenes, unidades, total, productos: [{producto_id, nombre, cantidad, total}]}`. Solo pedidos cobrados y no cancelados ni anulados; cuenta por el día en que se tomó el pedido. |
| `GET /mesas` | Con sesión | Tablero: cada mesa con su orden abierta (si tiene). `?todas=1` incluye las desactivadas. |
| `GET /mesas/:numero` | Con sesión | Una mesa. |
| `PUT /mesas/cantidad` | ADMIN | Body `{cantidad}` (1 a 99). 409 si una mesa que se quita tiene pedido abierto. |
| `GET /ordenes` | ADMIN / CAJERO | Lista. Filtros: `?estado=PENDIENTE,LISTA`, `?estado_pago=`, `?mesa=`. |
| `GET /ordenes/:id` | Con sesión | Una orden con su detalle y tandas. |
| `POST /ordenes` | Con sesión | Crear. Body `{productos:[{producto_id, cantidad}], mesa?, paga_al_final?}`. Cada producto puede llevar `sin: ["Cebolla", ...]` (hasta 12 notas de 40 caracteres). Guarda quién la tomó (`tomado_por`, `tomado_por_nombre`). Un MESERO solo puede crear pedidos de mesa con `paga_al_final: true` (si no, 403). |
| `POST /ordenes/:id/productos` | Con sesión | Agregar una tanda a una orden abierta. |
| `PATCH /ordenes/:id/estado` | Con sesión | Cambiar el estado (`{estado}`). Para `CANCELADA` el body lleva **`motivo`** obligatorio (5 a 255). |
| `POST /ordenes/:id/cancelar-producto` | Con sesión | Cancelar un producto de un pedido sin pagar, aunque esté entregado. Body `{detalle_id, cantidad?, motivo}` (sin cantidad = todas). Si no queda nada, el pedido queda cancelado. 409 si el pedido está pagado. |
| `POST /ordenes/:id/anular` | ADMIN + clave interna | Lo usa facturación al aprobar una anulación: deja el pedido `CANCELADA` y `PAGADA`. Repetirlo es inofensivo. Pedirlo directo (sin la clave interna) da 403. |
| `GET /ordenes/abiertas` | ADMIN / CAJERO | Pedidos abiertos de todos los cajeros (los que impiden cerrar el turno). |
| `GET /cancelaciones/turno?desde=&hasta=&usuario_id=` | ADMIN / CAJERO | Cancelaciones de un cajero entre dos momentos (la ventana de su turno; fechas ISO). Un cajero solo ve las suyas. Lo usa turnos. |
| `GET /cancelaciones?desde=&hasta=&orden_id=&tipo=` | ADMIN | Cancelaciones con motivo, quién y valor (por defecto, últimos 30 días). `tipo`: `ORDEN` o `PRODUCTO`. |
| `PATCH /ordenes/:id/pago` | Con sesión + clave interna | Lo usa facturación para marcar pagada (`{estado_pago, subtotal}`). Pedirlo directo (sin la clave interna) da 403. |

### facturacion (`:3004`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `POST /facturas` | Con sesión + turno abierto | Cobrar. Body `{orden_id, propina?, pagos:[{metodo_pago, valor}]}` y header **`Idempotency-Key`** obligatorio. `metodo_pago`: `EFECTIVO`, `TARJETA` o `TRANSFERENCIA`. Sin turno abierto responde 409 con `codigo: "SIN_TURNO"`. |
| `GET /facturas`, `GET /facturas/:id` | Con sesión | Consultar facturas. El ADMIN ve todas; un cajero, solo las que cobró él (una ajena da 403). |
| `GET /facturas/orden/:orden_id` | Quien la cobró o ADMIN | La factura de una orden (`id`, `codigo`, `total`, `estado`). |
| `POST /solicitudes` | Con sesión + turno abierto | Pedir una anulación, cambio de método o devolución. Body `{factura_id, tipo, motivo, pagos?, items?}` (`pagos` para `CAMBIO_METODO`, `items:[{detalle_id, cantidad}]` para `DEVOLUCION_PARCIAL`). 409 si ya hay una pendiente o la factura está anulada. |
| `GET /solicitudes?estado=&turno_id=&factura_id=&por_devolver=1` | Con sesión | El ADMIN ve todas; un cajero, las suyas. |
| `POST /solicitudes/:id/aprobar` | ADMIN | Body `{valor_devolver?, nota?}`. Una anulación deja la factura `ANULADA` y el pedido cancelado. |
| `POST /solicitudes/:id/rechazar` | ADMIN | Body `{nota}` obligatoria. |
| `GET /solicitudes/por-entregar` | Con sesión | `{cantidad, total, lista}`: devoluciones aprobadas sin entregar, de cualquier cajero (ese dinero queda apartado en la caja). |
| `POST /facturas/:id/cambio-producto` | Con turno abierto | Cambia un producto de una venta ya cobrada. Body `{detalle_id, producto_id, cantidad?, motivo, metodo_pago?, referencia?}` (`metodo_pago` por defecto `EFECTIVO`, solo se usa si hay diferencia). Un cajero solo en ventas suyas. Responde 201 con `{mensaje, repetido, cambio, orden}`; si la `referencia` ya existía, 200 con `repetido: true` y el mismo cambio. 409 si hay solicitud pendiente, la venta está anulada o el producto está agotado. |
| `GET /cambios?turno_id=&factura_id=&desde=&hasta=` | Con sesión | `{cantidad, excedente, devuelto, lista}`. El ADMIN ve todos; un cajero, los suyos. |
| `POST /solicitudes/:id/devolver` | Con turno abierto | Confirma que se devolvió el dinero (puede ser otro cajero distinto del que la pidió). Body `{metodo_devolucion}`. |
| `GET /reportes/resumen?desde=&hasta=&usuario_id=` | ADMIN | Ventas por rango (AAAA-MM-DD, máximo 366 días; sin fechas = hoy). Con `usuario_id`, solo lo que cobró ese cajero. |
| `GET /reportes/por-dia?desde=&hasta=` | ADMIN | Ventas día por día (todos los días del rango, hasta 366): `{dias: [{fecha, facturas, ventas, propinas, devuelto}]}`; sirve para compararlas con los gastos. |
| `GET /reportes/turno/:id` | Dueño del turno o ADMIN | Ventas de un turno (un cajero solo ve lo que cobró él). |
| `GET /reportes/mis-ventas?desde=&hasta=` | Con sesión | Lo que cobró quien consulta (siempre el usuario del token, no se puede pedir el de otro): hoy, o un rango de máximo 31 días. |

Los reportes devuelven: `facturas`, `subtotal`, `propinas`, `total`, `por_metodo` (por cada método: `total`, `pagos` y `facturas`), `devoluciones` (total y por método de lo devuelto a clientes), `solicitudes_pendientes` y `lista` (hasta 500 facturas, cada una con su `estado`, sus `pagos` para poder filtrar por método y un resumen de sus `solicitudes`).

### inventario (`:3006`)

El servicio es de ADMIN y CAJERO (el MESERO recibe 403). Las cantidades aceptan hasta 4 decimales y pueden venir como número o como texto (`"1,5"` o `"1.5"`).

| Método y ruta | Quién | Descripción |
|---|---|---|
| `GET /inventario/insumos[?todos=1]` | ADMIN, CAJERO | Insumos con `tiene_movimientos`, `stock`, `minimo`, `costo_promedio`, `valor` y `estado` (`OK`, `BAJO`, `AGOTADO`). `todos=1` incluye los desactivados. |
| `GET /inventario/avisos` | ADMIN, CAJERO | `{agotados, bajos, lista}`: lo que alimenta el número rojo del menú. |
| `POST /inventario/insumos` | ADMIN, CAJERO | `{nombre, unidad, tipo?, minimo?}`. `tipo` es `COMPRADO` (por defecto) o `PRODUCIDO`. 409 si el nombre ya existe. |
| `PATCH /inventario/insumos/:id` | ADMIN, CAJERO | `{nombre?, unidad?, minimo?, activo?}`. 409 si cambias la unidad con movimientos o desactivas un insumo que está en recetas. |
| `DELETE /inventario/insumos/:id` | ADMIN, CAJERO | Elimina un insumo que nunca se usó (`{eliminado: true}`) o, si ya tiene movimientos o producciones, lo archiva (`{archivado: true, insumo}`; se restaura con `PATCH {activo: true}`). 409 si está en alguna receta. |
| `GET /inventario/insumos/:id/movimientos` | ADMIN, CAJERO | Historial (`?limite=` hasta 1000, `?desde=&hasta=` en AAAA-MM-DD): `{insumo, movimientos}`. |
| `POST /inventario/entradas` | ADMIN, CAJERO | Compra: `{insumo_id, cantidad, pago, costo_total?, nota?}`. `pago` es `CAJA` (efectivo), `TARJETA`, `TRANSFERENCIA` o `FUERA_DE_CAJA`; `costo_total` son pesos enteros mayores que cero y solo puede faltar con `FUERA_DE_CAJA` y un turno abierto (sin costo no cambia el costo promedio). Si hay costo, la compra se anota como gasto en turnos y la respuesta trae `gasto: {estado: TURNO\|SIN_TURNO\|NINGUNO\|ERROR, aviso?}`; con `ERROR` la entrada igual quedó registrada. |
| `POST /inventario/movimientos/:id/anular` | ADMIN, CAJERO | Anula un ingreso (compra): `{motivo}` (3 letras o más). Resta lo que había entrado con un movimiento `ANULACION_COMPRA`, deja el ingreso marcado como anulado (con motivo y quién) y quita el gasto de esa compra. El ADMIN anula cualquiera; el CAJERO solo uno que dio él en su turno abierto (403 si no). 409 si ya estaba anulado o si ya se usó parte de esa mercancía (el stock no alcanza para restarla). Responde `{despues, insumo, gasto: {estado: QUITADO, YA_NO_ESTABA, NINGUNO, SIN_VINCULO o ERROR, aviso?}}`. El historial trae `puede_anular` por movimiento. |
| `POST /inventario/mermas` | ADMIN, CAJERO | `{insumo_id, cantidad, motivo}` (motivo de 3 letras o más). 409 si es más de lo que hay. |
| `POST /inventario/producciones` | ADMIN, CAJERO | `{origen_id, cantidad_usada, resultado_id, cantidad_obtenida, peso_por_unidad?, notas?}`. Devuelve la pérdida y el costo por unidad. 409 si no alcanza lo que se gasta; 400 si las unidades pesan más de lo gastado. Todo en una transacción. |
| `GET /inventario/producciones` | ADMIN, CAJERO | Últimas producciones. |
| `POST /inventario/conteos` | ADMIN, CAJERO | `{items: [{insumo_id, contado}], nota?}` (hasta 300, sin repetir). Ajusta cada insumo a lo contado y devuelve las diferencias. |
| `GET /inventario/recetas` | ADMIN, CAJERO | Recetas por producto, con su costo de una unidad. |
| `PUT /inventario/recetas/:producto_id` | ADMIN, CAJERO | `{ingredientes: [{insumo_id, cantidad}]}` reemplaza la receta (lista vacía = sin receta). |
| `POST /inventario/consumos` | Solo el sistema (token + clave interna) | Lo llama `ordenes`: `{referencia, tipo: "VENTA" \| "DEVOLUCION", lineas: [{producto_id, cantidad}]}`. La `referencia` identifica la tanda (`ORD-12-T1`), la cancelación (`ORD-12-X`, `CAN-77`) o el cambio (`CB-...`): si se repite, no se descuenta dos veces. Nunca falla por falta de stock; devuelve `{aplicado, repetido, avisos, sin_receta}`. |

### turnos (`:3005`)

| Método y ruta | Quién | Descripción |
|---|---|---|
| `GET /turnos/hay-abierto` | Con sesión + clave interna | `{abierto, cantidad}`: hay algún turno abierto (de cualquiera). Lo usa ordenes para los meseros; funciona con el token de un mesero porque va antes de la barrera de rol. |
| `GET /turnos/actual` | Con sesión | Mi turno abierto (o `null`). Lo usa facturación. |
| `GET /turnos/actual/cuadre` | Con sesión | Ventas del turno + efectivo esperado (con y sin base, ya sin devoluciones, gastos en efectivo ni retiros, y más los ingresos) + comprobantes, gastos, devoluciones por entregar y avance guardado. |
| `GET /turnos/apertura` | Con sesión | Cuánto debería haber al abrir (lo que dejó el último cierre). |
| `GET /turnos/pedidos-abiertos` | Con sesión | `{total, pedidos}`: los pedidos abiertos que impiden cerrar. |
| `POST /turnos/abrir` | Con sesión | Body `{base_efectivo y/o conteo, nota?}`. 409 si ya tienes un turno abierto; 400 `NOTA_REQUERIDA` si la base no coincide y no hay nota. |
| `POST /turnos/cerrar` | Con sesión | Body `{conteo, incluye_base, deja_en_caja, datafono_total, notas?, comprobantes_nota?}`. `deja_en_caja` y `datafono_total` son obligatorios. 400 `NOTA_COMPROBANTES_REQUERIDA` si hubo transferencias netas y ningún comprobante y falta `comprobantes_nota` (3 a 255 caracteres; se descarta si no hacía falta). 409 `PEDIDOS_ABIERTOS` si hay pedidos abiertos. |
| `GET/POST /turnos/actual/gastos` | Con sesión | Ver o anotar un gasto del turno (`{motivo, valor, metodo_pago?, categoria_id?}`, efectivo por defecto; la categoría es opcional, pero si viene debe existir y estar activa). Devuelve `{cantidad, total, por_metodo, lista}` y cada gasto trae su `categoria`. |
| `DELETE /turnos/actual/gastos/:id` | Con sesión | Quitar un gasto. |
| `GET/POST /turnos/actual/efectivo` | Con sesión | Ver o anotar un retiro o ingreso de efectivo del turno (`{tipo: "RETIRO" o "INGRESO", motivo, valor}`; motivo de 3 a 255 caracteres, valor entero en pesos, hasta 200 por turno). Devuelve `{cantidad, retiros, ingresos, neto, lista}`. No es gasto ni venta: solo mueve el efectivo esperado. |
| `DELETE /turnos/actual/efectivo/:id` | Con sesión | Quitar un movimiento del turno abierto. |
| `GET /turnos/:id/efectivo` | Dueño o ADMIN | Los retiros e ingresos de un turno (abierto o cerrado). |
| `GET/PUT/DELETE /turnos/actual/borrador` | Con sesión | Ver, guardar (`{datos}`) o descartar el avance del cierre. |
| `GET /turnos/actual/cancelaciones` | Con sesión | Pedidos y productos que cancelé en mi turno, con su motivo. |
| `GET/POST /turnos/actual/comprobantes` | Con sesión | Ver o anotar un comprobante (`{valor}`). |
| `DELETE /turnos/actual/comprobantes/:id` | Con sesión | Quitar uno. |
| `GET /turnos/mios?desde=&hasta=` | Con sesión | Mis últimos 15 turnos, o los de un rango de máximo 31 días (siempre y solo los del usuario del token). |
| `GET /turnos/:id`, `GET /turnos/:id/comprobantes`, `/gastos`, `/cancelaciones` | Dueño o ADMIN | Un turno, sus comprobantes, sus gastos y sus cancelaciones. |
| `GET /turnos?desde=&hasta=&estado=&usuario_id=` | ADMIN | Historial (de todos o de un cajero). |
| `POST /gastos/de-compra` | Solo el sistema (clave interna) | La llama `inventario` al dar ingreso: `{motivo, valor, metodo_pago, desde_caja}`. Con `desde_caja` y turno abierto del usuario es gasto de ese turno; si no, gasto sin turno. |
| `DELETE /gastos/de-compra/:id` | Solo el sistema (clave interna) | La llama `inventario` al anular un ingreso: quita el gasto de esa compra (solo gastos que nacieron de una compra de inventario, 404 si no). Funciona aunque el gasto sea de un turno ya cerrado: el cierre queda como estaba. |
| `DELETE /gastos/sin-turno/:id` | ADMIN | Quita un gasto sin turno (compra de inventario fuera de la caja o sin turno abierto); 404 si no existe o es de un turno. |
| `GET /gastos/categorias[?todas=1]` | Con sesión (caja) | Categorías de gasto activas; el ADMIN con `todas=1` ve también las desactivadas. |
| `POST /gastos/categorias`, `PATCH /gastos/categorias/:id` | ADMIN | Crear (`{nombre}`; si existía desactivada, la reactiva) y renombrar o activar/desactivar (`{nombre?, activa?}`). Nunca se borran. |
| `GET/POST /gastos/fijos`, `PATCH /gastos/fijos/:id`, `DELETE /gastos/fijos/:id` | ADMIN | Gastos fijos (`{nombre, valor, periodicidad: MENSUAL\|SEMANAL, categoria_id?, desde?}`); PATCH cambia nombre y categoría. |
| `POST /gastos/fijos/:id/valor` | ADMIN | `{valor, desde?}`: el valor nuevo rige desde esa fecha y lo anterior queda como estaba (termina el día anterior y nace un registro nuevo). |
| `POST /gastos/fijos/:id/terminar` | ADMIN | `{hasta?}`: último día en que el gasto se cuenta (hoy por defecto). |
| `GET /gastos/resumen?desde=&hasta=` | ADMIN | Estadísticas del rango (máximo 366 días; sin fechas = hoy): total, variables y fijos, `por_categoria`, `por_dia`, `fijos_detalle`, el periodo `anterior` para comparar y la lista de gastos de los turnos (hasta 200). Los fijos se reparten por días: mensual entre los días del mes, semanal entre los 7 días (lunes a domingo), redondeando con la cuenta acumulada para que un mes o una semana completos sumen exactamente su valor. |
| `POST /turnos/:id/cerrar` | ADMIN | Cerrar el turno de otro cajero (mismo body que cerrar). |

`conteo` es un objeto `{ "50000": 2, "2000": 3, ... }` con la cantidad de cada billete o moneda. Denominaciones válidas (pesos): 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100 y 50.

---

## Bases de datos y migraciones

Esquemas completos (se ejecutan solos con el volumen vacío): `databases/1_perrones.sql` (productos), `2_ordenes.sql`, `3_facturacion.sql`, `4_usuarios.sql` (incluye el admin inicial), `5_turnos.sql` y `6_inventario.sql`.

Si ya tienes datos, aplica solo las migraciones que falten, en orden, de `databases/migraciones/`. Cada una tiene su par `_revertir`. **Solo agregan** columnas o tablas; no borran datos.

| Migración | Qué agrega |
|---|---|
| 001 | Estados de la orden (`PENDIENTE`, `ENTREGADA`, `CANCELADA`) |
| 002 | Mesas, tandas, cuentas abiertas y estado `LISTA` |
| 003 | `productos.disponible` (agotado / disponible) |
| 004 | Servicio de turnos (base `turnos`) y `turno_id` / `usuario_id` en las facturas |
| 005 | Dinero que queda en caja, nota de apertura y tabla de comprobantes |
| 006 | `turnos.datafono_total` |
| 007 | Anulaciones y devoluciones: `facturas.estado`, tabla `facturacion.solicitudes` y columnas de devoluciones en `turnos`. Se puede repetir sin problema. |
| 008 | Tabla `ordenes.cancelaciones` (motivo de cada cancelación). Se puede repetir sin problema. |
| 009 | Gastos del turno (tabla `turnos.gastos`), foto de gastos y devoluciones apartadas en `turnos`, y `borrador_cierre` (cierre guardado). Se puede repetir sin problema. |
| 010 | Cambio de producto en una venta pagada: tablas `facturacion.cambios` y `ordenes.cambios_producto`. Se puede repetir sin problema. **Aplícala antes de reconstruir** `ordenes` y `facturacion`: `GET /ordenes/:id` ya lee esa tabla. |
| 011 | Sesiones y bloqueo de login: tablas `usuarios.sesiones` e `usuarios.intentos_login`. Se puede repetir sin problema. **Aplícala antes de reconstruir** `usuarios`: sin esas tablas nadie puede iniciar sesión. |
| 012 | Rol MESERO (`usuarios.rol`) y quién tomó cada pedido y cada tanda (`ordenes.tomado_por`, `ordenes.tomado_por_nombre`, `detalle_orden.tomado_por_nombre`). Se puede repetir sin problema. **Aplícala antes de reconstruir** `usuarios` y `ordenes`: las consultas ya leen esas columnas. Los pedidos anteriores quedan sin nombre (la comanda usa entonces el que guardó el navegador, si lo hay). |
| 013 | Notas del pedido en el servidor: `detalle_orden.sin` (lo que el cliente no quiere en cada producto). Se puede repetir sin problema. **Aplícala antes de reconstruir** `ordenes`. |
| 014 | Servicio de inventario: base nueva `inventario` (insumos, recetas, movimientos, producciones y consumos). Se puede repetir sin problema; no toca ninguna otra base. **Aplícala antes de levantar** `inventario` (con el volumen vacío se crea sola desde `6_inventario.sql`). |
| 015 | Categorías de gasto (`turnos.categorias_gasto`, con siete de ejemplo), `gastos.categoria_id` (los gastos anteriores quedan "sin categoría") y gastos fijos (`turnos.gastos_fijos`). Se puede repetir sin problema; solo agrega. **Aplícala antes de reconstruir** `turnos` (con el volumen vacío ya viene en `5_turnos.sql`). |
| 016 | Gastos sin turno: `gastos.turno_id` acepta NULL (compras de inventario que no salieron de la caja; cuentan como gasto variable pero no tocan ningún cuadre). Se puede repetir sin problema; no modifica datos. **Aplícala antes de reconstruir** `turnos` e `inventario` (con el volumen vacío ya viene en `5_turnos.sql`). Revertirla borra los gastos sin turno. |
| 017 | Retiros e ingresos de efectivo: tabla `turnos.movimientos_efectivo` (tipo, motivo, valor, quién) y la foto del cierre (`retiros_efectivo`, `ingresos_efectivo`, `movimientos_efectivo_cantidad`; los turnos viejos quedan sin esos datos y no los muestran). Se puede repetir sin problema. **Aplícala antes de reconstruir** `turnos`. |
| 018 | Anular un ingreso de inventario: `inventario.movimientos` acepta el tipo `ANULACION_COMPRA` y suma `anulado_por_id`, `anula_id` y `gasto_id` (los movimientos anteriores quedan en NULL; los ingresos viejos que tenían gasto no están unidos a él). Se puede repetir sin problema. **Aplícala antes de reconstruir** `inventario` y `turnos`. |
| 019 | Razón cuando no hubo comprobantes: `turnos.comprobantes_nota` (los turnos anteriores quedan en NULL). Se puede repetir sin problema. **Aplícala antes de reconstruir** `turnos`: sin la columna no se puede cerrar ningún turno. |
| 020 | Auditoría: tabla `usuarios.auditoria` (quién, cuándo, qué; solo se agrega). Se puede repetir sin problema; solo crea la tabla. **Aplícala antes de reconstruir** los servicios: sin la tabla las anotaciones fallan en silencio (la aplicación sigue funcionando, pero no queda registro) y la pantalla de Auditoría da error. |

Cómo aplicar una migración en la base que está corriendo en Docker:

```bash
docker cp databases/migraciones/006_turnos_datafono.sql perrones_db:/tmp/006.sql
docker exec perrones_db sh -c "mysql -uroot -t < /tmp/006.sql"
```

Si una migración ya estaba aplicada, mostrará un error "Duplicate column": es inofensivo. Después reconstruye los servicios afectados, por ejemplo `docker compose up -d --build turnos frontend`.

---

## Pruebas y revisión de datos

En la carpeta `scripts/` (Windows PowerShell):

* **`verificar_flujo.ps1`**: prueba de punta a punta contra el sistema real en Docker (seguridad, sesiones y bloqueo de login, órdenes, facturación, reintentos y peticiones simultáneas, mesas, panel de administración, turnos, inventario, gastos y productos más vendidos, auditoría y seguridad de la API —CORS, cabeceras y errores— y coherencia de todos los datos). Pide la contraseña del admin y crea sus propios datos de prueba (incluido un producto temporal que luego borra). Con `-Limpiar` borra al final los datos de prueba que creó. **Nunca toca los productos reales.** Para probar las rutas internas de ordenes (y el candado del total) necesita la `INTERNAL_KEY`: la lee del `.env` de la carpeta del proyecto o se la das con `-ClaveInterna`; sin ella omite esa prueba y avisa. Si hay pedidos abiertos que no son de la prueba, se detiene y avisa (con ellos abiertos no se podría cerrar ningún turno de prueba); con **`-ResolverPedidosAbiertos`** los deja en orden (entrega los pagados y cancela los no pagados con un motivo de prueba), así que úsalo solo si son de pruebas.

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
├── docker-compose.yml        # MySQL + los 6 servicios + frontend
├── .env.example              # JWT_SECRET y duración de la sesión
├── databases/                # esquemas (1 a 6) y migraciones/
├── scripts/                  # verificación y revisión de datos
├── usuarios/ productos/ ordenes/ facturacion/ turnos/ inventario/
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
cp .env.example .env     # completa DB_*, JWT_SECRET (el mismo en todos), las URLs de los otros servicios y, en ordenes, facturacion y turnos, INTERNAL_KEY (la misma en las tres)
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

* El `middlewares/auth.js` es el mismo en los seis servicios (valida el token y ofrece `requireRol("ADMIN")`). Los tokens se firman con una implementación propia de JWT HS256 usando `crypto`.
* Los montos son enteros en todas las capas; los servicios validan y rechazan decimales.
* En el frontend, las constantes y los hooks van en archivos `.js` aparte de los componentes (regla de `react-refresh`), y las cargas iniciales se hacen con `setTimeout(cargar, 0)` (regla de ESLint del proyecto).
* El estado del turno (abierto o cerrado) vive en `context/TurnoContext.js` y `TurnoProvider.jsx`; las funciones de `API/turnosApi.js` emiten el evento `turno-cambiado` para refrescar las pantallas.

---

## Limitaciones conocidas y pendientes

* El token se guarda en `localStorage` del navegador (no en una cookie `httpOnly`): si alguien lograra inyectar código en la página, podría leerlo. Por eso dura solo 15 minutos y cerrar sesión lo revoca en el servidor. Pasarlo a una cookie `httpOnly` y añadir una política de contenido (CSP) en el frontend queda para el paquete de producción, cuando haya un proxy con HTTPS delante: con el servidor de desarrollo de Vite una CSP estricta rompería la pantalla.
* La auditoría es de mejor esfuerzo (si `usuarios` está caído en ese instante, esa línea no se guarda) y, como cualquier tabla, la puede modificar quien tenga acceso directo a la base de datos. El límite de peticiones se cuenta en memoria de cada servicio. Los contenedores corren como administrador (root) y el frontend sigue siendo el servidor de desarrollo de Vite: ambos se corrigen en el paquete de producción.
* El bloqueo de login es por correo, no por dirección IP: quien conozca un correo real puede bloquear esa cuenta 30 minutos escribiendo claves malas (el ADMIN la desbloquea). A cambio, un atacante no puede probar claves sin límite. El aviso por correo necesita `nodemailer` instalado en `usuarios` (ver Puesta en marcha); sin él el bloqueo funciona pero solo queda en el log.
* Un cambio de rol o la eliminación de un usuario se nota al renovar la sesión (hasta 15 minutos después), no al instante.
* Los productos devueltos o anulados en una venta ya cobrada no devuelven insumos al inventario (el plato ya se preparó) y una devolución parcial no cambia el pedido de cocina (el cambio de producto sí lo corrige).
* Una venta solo admite una solicitud pendiente a la vez, y mientras la tenga no se puede cambiar un producto.
* Un cambio de producto que reabre un pedido ya entregado falla si otra orden ya ocupó la mesa (el mensaje lo explica).
* La comanda se imprime desde el navegador del cajero: no hay una impresora de cocina conectada al servidor ni pantalla de cocina. El nombre de quien tomó el pedido y las notas "sin ingredientes" ya las guarda el servidor (la reimpresión desde cualquier equipo las trae; solo los pedidos anteriores dependen del navegador). La comanda de un cambio de producto no dice qué producto salió (solo trae el nuevo).
* Si el registro del cambio fallara en facturación justo después de corregirse la orden, no se revierte solo: queda el aviso `[CRITICO]` en el log y la revisión 36 de `consistencia.sql`.
* La clave interna protege las rutas de `ordenes` que mueven dinero, pero quien tenga acceso al `.env` o a los contenedores la conoce: no sustituye proteger el servidor. Los puertos de los servicios (3001 a 3006) siguen publicados para que el navegador los use; en producción conviene dejar abierto solo el del frontend y poner el resto detrás de un proxy.
* Si un cobro cae justo entre la lectura del resumen y el cierre del turno, esa factura queda con el turno pero fuera de la foto del cierre (la revisión 13 de `consistencia.sql` lo detecta).
* Deshacer el pago de una cuenta ya cerrada falla si otra orden ya ocupó la mesa.
* Los comprobantes de transferencia guardan solo el valor, no la foto.
* Las estadísticas de gastos cuentan el gasto variable por el día en que se anotó y reparten cada gasto fijo por días; "ventas menos gastos" no incluye el costo de los insumos ni lo que se pague fuera del sistema. El ranking de productos toma la fecha en que se tomó el pedido (no la del cobro), y la ganancia por producto usa el costo actual de la receta, no el que tenía el día de la venta.
* Un gasto fijo no cambia de valor hacia atrás: para corregir uno que se creó mal desde el principio se edita o se borra y se crea de nuevo (el cambio de valor normal, con fecha, conserva el historial).
* Pendiente de decidir: el resto de la matriz de permisos del cajero.
* Ideas a futuro: nota crédito electrónica, subir imágenes de productos (hoy solo enlace), editar el nombre de cada mesa y factura electrónica ante la DIAN.

---

## Autor

Sebastián Becerra
