<#
  Verifica el flujo ordenes + facturacion contra los contenedores REALES.

  Uso (desde la carpeta del proyecto, con los contenedores arriba):
      powershell -ExecutionPolicy Bypass -File .\scripts\verificar_flujo.ps1

  Opciones:
      -Correo      usuario con el que inicia sesion (por defecto admin@perrones.local)
      -Password    contrasena (si no la pasas, te la pide)
      -ClaveInterna  la INTERNAL_KEY del sistema (si no la pasas, la lee de .env en la carpeta del proyecto;
                   sin ella se omite la prueba que llama directo a ordenes)
      -Limpiar     al terminar borra de la base de datos lo que creo la prueba
      -ResolverPedidosAbiertos  si ya hay pedidos abiertos que NO son de la prueba, en vez de parar los deja en orden
                   al empezar: los pagados se marcan ENTREGADOS y los no pagados se CANCELAN con el motivo
                   "Prueba automatica (verificar_flujo)" (modifica esos pedidos; solo usalo si son de pruebas)

  La seccion de sesiones y bloqueo de login crea un CAJERO de prueba, lo bloquea a proposito con claves malas,
  lo desbloquea, prueba renovar/cerrar sesion y lo borra (si tienes el aviso por correo configurado, llega
  UN correo de bloqueo de esa cuenta de prueba).
  La seccion del rol MESERO crea un mesero de prueba, comprueba que no puede cobrar ni entrar a caja, toma un
  pedido en una mesa libre (con dos tandas, una de otra persona) y lo cancela para dejar la mesa libre.

  La seccion de inventario (14b) crea insumos de prueba ("ZZ Prueba ...") y un producto de prueba con receta,
  prueba compras, produccion de bolsas, mermas, conteo y que un pedido descuente (y una cancelacion devuelva) los
  insumos. Se omite si el servicio de inventario no responde (aplica la migracion 014 y levanta el servicio).

  La seccion de mesas usa UNA mesa libre del tablero (si no hay ninguna libre se omite).
  La seccion del panel de administracion crea y borra al final un producto y un usuario
  CAJERO de prueba, y sube y baja la cantidad de mesas (queda como estaba).
  Los cobros exigen un turno abierto: si no tienes uno, la prueba abre un turno de prueba al
  empezar y lo cierra al final. Si ya tenias uno abierto, las ventas de prueba entran en el
  (y desaparecen con -Limpiar). La seccion de turnos usa otro CAJERO de prueba con sus propios turnos.

  IMPORTANTE: crea ordenes y facturas de PRUEBA en tu base de datos real.
  Al final imprime (y guarda en scripts\limpiar_pruebas.sql) el SQL para borrarlas.
#>
param(
  [string]$Correo = "admin@perrones.local",
  [string]$Password = "",
  [string]$ClaveInterna = "",
  [string]$UsuariosUrl = "http://localhost:3003",
  [string]$ProductosUrl = "http://localhost:3001",
  [string]$OrdenesUrl = "http://localhost:3002",
  [string]$FacturacionUrl = "http://localhost:3004",
  [string]$TurnosUrl = "http://localhost:3005",
  [string]$InventarioUrl = "http://localhost:3006",
  [string]$ContenedorDb = "perrones_db",
  [switch]$Limpiar,
  [switch]$ResolverPedidosAbiertos
)

$ErrorActionPreference = "Stop"

# La clave interna (INTERNAL_KEY) la comparten facturacion y ordenes. Esta prueba la necesita para
# llamar directo a ordenes como lo hace facturacion; si no se pasa, se busca en el .env del proyecto.
if (-not $ClaveInterna) {
  $archivoEnv = Join-Path $PSScriptRoot "..\.env"
  if (Test-Path $archivoEnv) {
    $lineaClave = Get-Content $archivoEnv | Where-Object { $_ -match '^\s*INTERNAL_KEY\s*=' } | Select-Object -First 1
    if ($lineaClave) { $ClaveInterna = (($lineaClave -replace '^\s*INTERNAL_KEY\s*=', '').Trim()).Trim('"') }
  }
}

$script:pasan = 0
$script:fallan = 0
$script:inventarioProbado = $false
$script:gastosProbados = $false
$script:ordenesCreadas = @()
$script:facturasCreadas = @()
$script:clavesUsadas = @()

function Check($nombre, $condicion, $detalle) {
  if ($condicion) {
    $script:pasan++
    Write-Host ("  [OK]    " + $nombre) -ForegroundColor Green
  } else {
    $script:fallan++
    Write-Host ("  [FALLA] " + $nombre) -ForegroundColor Red
    if ($detalle) { Write-Host ("          " + $detalle) -ForegroundColor Yellow }
  }
}

function Titulo($texto) { Write-Host ""; Write-Host $texto -ForegroundColor Cyan }

# Llama a la API y devuelve @{ Status; Data; Text } sin lanzar error en 4xx/5xx
# Devuelve @{ Status; Data; Text; Headers }. $Extra: encabezados adicionales (por ejemplo Origin).
function Invoke-Api($Method, $Url, $Body, $Token, $Key, $Clave = $null, $Extra = $null) {
  $headers = @{}
  if ($Extra) { foreach ($k in $Extra.Keys) { $headers[$k] = $Extra[$k] } }
  if ($Token) { $headers["Authorization"] = "Bearer $Token" }
  if ($Key) { $headers["Idempotency-Key"] = $Key }
  if ($Clave) { $headers["X-Clave-Interna"] = $Clave }
  $params = @{ Method = $Method; Uri = $Url; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $Body) {
    $json = ConvertTo-Json -InputObject $Body -Depth 6 -Compress
    $params["Body"] = [System.Text.Encoding]::UTF8.GetBytes($json)
    $params["ContentType"] = "application/json; charset=utf-8"
  }
  $status = 0
  $text = ""
  $cabeceras = $null
  try {
    $r = Invoke-WebRequest @params
    $status = [int]$r.StatusCode
    $text = $r.Content
    $cabeceras = $r.Headers
  } catch {
    $resp = $_.Exception.Response
    if ($null -eq $resp) {
      return @{ Status = 0; Data = $null; Text = $_.Exception.Message; Headers = $null }
    }
    $status = [int]$resp.StatusCode
    $cabeceras = $resp.Headers
    $text = $_.ErrorDetails.Message
    if (-not $text) {
      try {
        $sr = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $text = $sr.ReadToEnd()
      } catch { $text = "" }
    }
  }
  $data = $null
  if ($text) { try { $data = $text | ConvertFrom-Json } catch { $data = $null } }
  return @{ Status = $status; Data = $data; Text = $text; Headers = $cabeceras }
}

# ¿La respuesta trae ese encabezado? (funciona con las cabeceras de Windows PowerShell 5.1 y de PowerShell 7)
function Tiene-Cabecera($cabeceras, $nombre) {
  if ($null -eq $cabeceras) { return $false }
  if ($cabeceras.PSObject.Methods.Name -contains "ContainsKey") { return [bool]$cabeceras.ContainsKey($nombre) }
  if ($cabeceras.PSObject.Properties.Name -contains "AllKeys") { return [bool]($cabeceras.AllKeys -contains $nombre) }
  if ($cabeceras.PSObject.Methods.Name -contains "Contains") { return [bool]$cabeceras.Contains($nombre) }
  return $false
}

function Nueva-Orden($token, $productoId, $cantidad) {
  $r = Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = $productoId; cantidad = $cantidad }) } $token $null
  if ($r.Status -eq 201) { $script:ordenesCreadas += [int64]$r.Data.orden_id }
  return $r
}

function Facturar($token, $ordenId, $pagos, $propina, $key) {
  if (-not $key) { $key = [guid]::NewGuid().ToString() }
  $script:clavesUsadas += $key
  $body = @{ orden_id = $ordenId; propina = $propina; pagos = @($pagos) }
  $r = Invoke-Api "POST" "$FacturacionUrl/facturas" $body $token $key
  if (($r.Status -eq 201) -and $r.Data.factura_id) { $script:facturasCreadas += [int64]$r.Data.factura_id }
  return $r
}

function Obtener-Orden($token, $id) { return (Invoke-Api "GET" "$OrdenesUrl/ordenes/$id" $null $token $null) }

# --- Ayudas para las pruebas de mesas ---
function Nueva-OrdenMesa($token, $productoId, $cantidad, $mesa, $abierta) {
  $body = @{ productos = @(@{ producto_id = $productoId; cantidad = $cantidad }); mesa = $mesa }
  if ($abierta) { $body["paga_al_final"] = $true }
  $r = Invoke-Api "POST" "$OrdenesUrl/ordenes" $body $token $null
  if ($r.Status -eq 201) { $script:ordenesCreadas += [int64]$r.Data.orden_id }
  return $r
}

function Agregar-Productos($token, $ordenId, $productoId, $cantidad) {
  return (Invoke-Api "POST" "$OrdenesUrl/ordenes/$ordenId/productos" @{ productos = @(@{ producto_id = $productoId; cantidad = $cantidad }) } $token $null)
}

function Cambiar-Estado($token, $id, $estado) {
  $cuerpo = @{ estado = $estado }
  # Cancelar siempre exige un motivo
  if ($estado -eq "CANCELADA") { $cuerpo["motivo"] = "Prueba automatica (verificar_flujo)" }
  return (Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$id/estado" $cuerpo $token $null)
}

function Obtener-Mesa($token, $numero) { return (Invoke-Api "GET" "$OrdenesUrl/mesas/$numero" $null $token $null) }

# Cobra una orden completa: subtotal exacto en efectivo y sin propina
function Facturar-Todo($token, $ordenId) {
  $o = Obtener-Orden $token $ordenId
  return (Facturar $token $ordenId @(@{ metodo_pago = "EFECTIVO"; valor = [int64]$o.Data.subtotal }) 0 $null)
}

# Con pedidos abiertos no se puede cerrar un turno. Antes de cerrar, deja en orden los pedidos que
# creo la prueba: los que no se han pagado se cancelan (con motivo) o se cobran si no se pueden
# cancelar (varias tandas), y los pagados se entregan.
function Resolver-Abiertos($token) {
  $ab = Invoke-Api "GET" "$OrdenesUrl/ordenes/abiertas" $null $token $null
  foreach ($o in @($ab.Data)) {
    $oid = [int64]$o.id
    if ($oid -le $script:idMaxInicio) { continue }
    if ($o.estado_pago -eq "PENDIENTE") {
      $c = Cambiar-Estado $token $oid "CANCELADA"
      if ($c.Status -ne 200) { $null = Facturar-Todo $token $oid }
    }
    $d = (Obtener-Orden $token $oid).Data
    if (($d.estado -ne "CANCELADA") -and (-not (($d.estado -eq "ENTREGADA") -and ($d.estado_pago -eq "PAGADA")))) {
      $null = Cambiar-Estado $token $oid "ENTREGADA"
    }
  }
}

# Lanza N peticiones de factura AL MISMO TIEMPO (procesos separados que esperan una hora de arranque comun)
function Facturar-Simultaneo($token, $ordenId, $valor, $cantidad, $mismaClave) {
  $claveComun = [guid]::NewGuid().ToString()
  $script:clavesUsadas += $claveComun
  $inicio = [DateTime]::UtcNow.AddSeconds(12 + $cantidad).Ticks
  $cuerpo = ConvertTo-Json -InputObject @{ orden_id = $ordenId; propina = 0; pagos = @(@{ metodo_pago = "EFECTIVO"; valor = $valor }) } -Depth 6 -Compress
  $jobs = @()
  for ($i = 0; $i -lt $cantidad; $i++) {
    if ($mismaClave) { $k = $claveComun } else { $k = [guid]::NewGuid().ToString(); $script:clavesUsadas += $k }
    $jobs += Start-Job -ArgumentList $FacturacionUrl, $token, $cuerpo, $k, $inicio -ScriptBlock {
      param($url, $tok, $body, $key, $ticks)
      while ([DateTime]::UtcNow.Ticks -lt $ticks) { Start-Sleep -Milliseconds 2 }
      try {
        $r = Invoke-WebRequest -Uri "$url/facturas" -Method Post -Body $body -ContentType "application/json" -UseBasicParsing -Headers @{ Authorization = "Bearer $tok"; "Idempotency-Key" = $key }
        [int]$r.StatusCode
      } catch {
        if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
      }
    }
  }
  $codigos = @($jobs | Wait-Job | Receive-Job)
  $jobs | Remove-Job -Force
  return $codigos
}

# ---------------------------------------------------------------------------
Titulo "0. Inicio de sesion y datos base"
if (-not $Password) {
  $seguro = Read-Host "Contrasena de $Correo" -AsSecureString
  $Password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))
}

$login = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $Correo; password = $Password } $null $null
Check "login correcto y devuelve token" (($login.Status -eq 200) -and $login.Data.token) ("estado " + $login.Status + " " + $login.Text)
if (-not (($login.Status -eq 200) -and $login.Data.token)) { Write-Host "No se puede continuar sin sesion." -ForegroundColor Red; exit 1 }
$token = $login.Data.token

$prods = Invoke-Api "GET" "$ProductosUrl/productos" $null $token $null
$producto = @($prods.Data) | Where-Object { $_.precio -and ([decimal]$_.precio -gt 0) -and (([decimal]$_.precio % 1) -eq 0) } | Select-Object -First 1
Check "hay un producto con precio entero para probar" ($null -ne $producto) "GET /productos devolvio estado $($prods.Status)"
if ($null -eq $producto) { exit 1 }
$pid_ = [int]$producto.id
Write-Host ("  Producto de prueba: " + $producto.nombre + " (id " + $pid_ + ", precio " + $producto.precio + ")")

# Con pedidos abiertos no se puede cerrar un turno y esta prueba cierra varios: si ya hay pedidos
# abiertos que no son de la prueba, se avisa y no se sigue.
$abAntes = Invoke-Api "GET" "$OrdenesUrl/ordenes/abiertas" $null $token $null
Check "el servicio de ordenes responde los pedidos abiertos" ($abAntes.Status -eq 200) ("estado " + $abAntes.Status + " " + $abAntes.Text)
if ($abAntes.Status -ne 200) { Write-Host "  Reconstruye ordenes: docker compose up -d --build ordenes" -ForegroundColor Red; exit 1 }
$script:abiertosViejos = @($abAntes.Data).Count
if (($script:abiertosViejos -gt 0) -and (-not $ResolverPedidosAbiertos)) {
  Write-Host ("  Hay " + @($abAntes.Data).Count + " pedido(s) abierto(s) que no son de la prueba (mesas ocupadas o pedidos por entregar/cobrar):") -ForegroundColor Red
  foreach ($o in @($abAntes.Data)) { Write-Host ("    " + $o.codigo + "  mesa " + $o.mesa + "  " + $o.estado + " / " + $o.estado_pago) -ForegroundColor Yellow }
  Write-Host "  La prueba cierra turnos y con pedidos abiertos no se puede. Entregalos, cobralos o cancelalos (con motivo) y vuelve a correrla," -ForegroundColor Red
  Write-Host "  o vuelve a correrla con -ResolverPedidosAbiertos para que los entregue (si estan pagados) o los cancele (si no) por ti." -ForegroundColor Red
  exit 1
}
$script:idMaxInicio = 0
foreach ($oo in @((Invoke-Api "GET" "$OrdenesUrl/ordenes" $null $token $null).Data)) { if ([int64]$oo.id -gt $script:idMaxInicio) { $script:idMaxInicio = [int64]$oo.id } }

# --- Turno de caja: sin turno abierto no se puede cobrar ---
$script:turnosCreados = @()
$script:turnoPropio = $false
$ta = Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $token $null
if ($ta.Status -ne 200) {
  Write-Host ("  No responde el servicio de turnos (estado " + $ta.Status + "). Aplica la migracion 004 y reconstruye: docker compose up -d --build turnos facturacion") -ForegroundColor Red
  exit 1
}
if ($null -eq $ta.Data.turno) {
  $to = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 100000; nota = "turno de prueba (verificar_flujo)" } $token $null
  if ($to.Status -ne 201) { Write-Host ("  No se pudo abrir un turno para la prueba: " + $to.Text) -ForegroundColor Red; exit 1 }
  $script:turnoPropio = $true
  $script:turnosCreados += [int64]$to.Data.turno.id
  Write-Host ("  Turno de prueba abierto (id " + $to.Data.turno.id + "). Se cierra al final.")
} else {
  Write-Host ("  Ya tienes un turno abierto (id " + $ta.Data.turno.id + "): las ventas de prueba entran en el y se borran con -Limpiar.") -ForegroundColor Yellow
}

if ($script:abiertosViejos -gt 0) {
  # Los pedidos abiertos anteriores se resuelven ahora (ya hay un turno abierto por si hubiera que cobrar)
  $maxInicio = $script:idMaxInicio
  $script:idMaxInicio = 0
  Resolver-Abiertos $token
  $script:idMaxInicio = $maxInicio
  $quedan = @((Invoke-Api "GET" "$OrdenesUrl/ordenes/abiertas" $null $token $null).Data).Count
  Check ("se dejaron en orden los " + $script:abiertosViejos + " pedidos abiertos anteriores") ($quedan -eq 0) ("quedan " + $quedan)
}

Titulo "1. Seguridad: sin token no se entra"
Check "GET /ordenes sin token -> 401" ((Invoke-Api "GET" "$OrdenesUrl/ordenes" $null $null $null).Status -eq 401)
Check "GET /facturas sin token -> 401" ((Invoke-Api "GET" "$FacturacionUrl/facturas" $null $null $null).Status -eq 401)

# Las acciones que mueven dinero o estados en ordenes solo las puede pedir facturacion (clave
# interna): ni con un token valido de ADMIN se pueden llamar directo. Ordenes inexistentes a
# proposito: si el permiso fallara, daria 404 en vez de 403 y no se danya nada real.
Check "ADMIN: marcar un pedido como pagado directo en ordenes (sin clave interna) -> 403" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/99999999/pago" @{ estado_pago = "PAGADA" } $token $null).Status -eq 403)
Check "ADMIN: cambiar un producto directo en ordenes (sin clave interna) -> 403" ((Invoke-Api "POST" "$OrdenesUrl/ordenes/99999999/cambiar-producto" @{ detalle_id = 1; producto_id = 1; referencia = "prueba-sin-clave-1" } $token $null).Status -eq 403)
Check "ADMIN: anular un pedido directo en ordenes (sin clave interna) -> 403" ((Invoke-Api "POST" "$OrdenesUrl/ordenes/99999999/anular" @{} $token $null).Status -eq 403)
Check "clave interna equivocada -> 403" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/99999999/pago" @{ estado_pago = "PAGADA" } $token $null "clave-equivocada").Status -eq 403)

Titulo "2. Crear orden"
$o = Nueva-Orden $token $pid_ 2
Check "POST /ordenes -> 201" ($o.Status -eq 201) ("estado " + $o.Status + " " + $o.Text)
Check "nace PENDIENTE / PENDIENTE" (($o.Data.estado -eq "PENDIENTE") -and ($o.Data.estado_pago -eq "PENDIENTE"))
Check "codigo con formato ORD-000000" ($o.Data.codigo -match '^ORD-\d{6,}$') $o.Data.codigo
$ordenId = [int64]$o.Data.orden_id
$subtotal = [int64]$o.Data.subtotal
$det = Obtener-Orden $token $ordenId
Check "GET /ordenes/:id trae su detalle (1 linea)" (@($det.Data.detalle).Count -eq 1)
Check "cantidad 0 -> 400" ((Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = $pid_; cantidad = 0 }) } $token $null).Status -eq 400)
Check "producto inexistente -> 404" ((Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = 999999; cantidad = 1 }) } $token $null).Status -eq 404)

Titulo "3. Reglas de estado (orden sin pagar)"
Check "entregar sin pagar -> 409" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ordenId/estado" @{ estado = "ENTREGADA" } $token $null).Status -eq 409)
Check "estado inventado -> 400" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ordenId/estado" @{ estado = "PAGADA" } $token $null).Status -eq 400)

Titulo "4. Validaciones de factura (no deben dejar rastro)"
$ef = { param($v) @(@{ metodo_pago = "EFECTIVO"; valor = $v }) }
Check "suma de pagos incorrecta -> 400" ((Facturar $token $ordenId (& $ef ($subtotal - 1)) 0 $null).Status -eq 400)
Check "pago con decimales -> 400" ((Facturar $token $ordenId (& $ef ($subtotal + 0.5)) 0 $null).Status -eq 400)
Check "propina con decimales -> 400" ((Facturar $token $ordenId (& $ef $subtotal) 0.5 $null).Status -eq 400)
Check "metodo de pago invalido -> 400" ((Facturar $token $ordenId @(@{ metodo_pago = "BITCOIN"; valor = $subtotal }) 0 $null).Status -eq 400)
Check "sin Idempotency-Key -> 400" ((Invoke-Api "POST" "$FacturacionUrl/facturas" @{ orden_id = $ordenId; pagos = (& $ef $subtotal) } $token $null).Status -eq 400)
Check "orden inexistente -> 404" ((Facturar $token 99999999 (& $ef $subtotal) 0 $null).Status -eq 404)
$ordSigue = Obtener-Orden $token $ordenId
Check "la orden sigue PENDIENTE de pago tras los rechazos" ($ordSigue.Data.estado_pago -eq "PENDIENTE")

Titulo "5. Facturar bien (propina 10% y pago mixto efectivo + tarjeta)"
$propina = [int64][math]::Round($subtotal * 0.1)
$total = $subtotal + $propina
$mitad = [int64][math]::Floor($total / 2)
$pagosOk = @(@{ metodo_pago = "EFECTIVO"; valor = $mitad }, @{ metodo_pago = "TARJETA"; valor = ($total - $mitad) })
$keyOk = [guid]::NewGuid().ToString()
$f = Facturar $token $ordenId $pagosOk $propina $keyOk
Check "POST /facturas -> 201" ($f.Status -eq 201) ("estado " + $f.Status + " " + $f.Text)
Check "codigo con formato FAC-000000" ($f.Data.codigo -match '^FAC-\d{6,}$') $f.Data.codigo
Check "total = subtotal + propina" ([int64]$f.Data.total -eq $total) ("esperado $total, recibido " + $f.Data.total)
$ordPagada = Obtener-Orden $token $ordenId
Check "la orden quedo PAGADA y sigue PENDIENTE de servicio" (($ordPagada.Data.estado_pago -eq "PAGADA") -and ($ordPagada.Data.estado -eq "PENDIENTE")) ("estado=" + $ordPagada.Data.estado + " pago=" + $ordPagada.Data.estado_pago)
$fDet = Invoke-Api "GET" "$FacturacionUrl/facturas/$($f.Data.factura_id)" $null $token $null
Check "la factura guardada tiene sus 2 pagos" (@($fDet.Data.pagos).Count -eq 2)

Titulo "6. Reintentos y duplicados"
$f2 = Facturar $token $ordenId $pagosOk $propina $keyOk
Check "misma clave -> 200 y MISMA factura (no duplica)" (($f2.Status -eq 200) -and ($f2.Data.factura_id -eq $f.Data.factura_id)) ("estado " + $f2.Status)
$f3 = Facturar $token $ordenId $pagosOk $propina $null
Check "misma orden con otra clave -> 409" ($f3.Status -eq 409) ("estado " + $f3.Status + " " + $f3.Text)

Titulo "7. Despues de pagar"
Check "cancelar una orden pagada -> 409" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ordenId/estado" @{ estado = "CANCELADA"; motivo = "Prueba automatica (verificar_flujo)" } $token $null).Status -eq 409)
Check "entregar la orden pagada -> 200" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ordenId/estado" @{ estado = "ENTREGADA" } $token $null).Status -eq 200)
Check "ENTREGADA es final: volver a entregar -> 409" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ordenId/estado" @{ estado = "ENTREGADA" } $token $null).Status -eq 409)

Titulo "8. Orden cancelada no se factura"
$oc = Nueva-Orden $token $pid_ 1
$ocId = [int64]$oc.Data.orden_id
Check "cancelar orden pendiente sin motivo -> 400" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ocId/estado" @{ estado = "CANCELADA" } $token $null).Status -eq 400)
Check "cancelar orden pendiente con motivo -> 200" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$ocId/estado" @{ estado = "CANCELADA"; motivo = "Prueba automatica (verificar_flujo)" } $token $null).Status -eq 200)
$fc = Facturar $token $ocId (& $ef ([int64]$oc.Data.subtotal)) 0 $null
Check "facturar orden cancelada -> 409" ($fc.Status -eq 409) ("estado " + $fc.Status + " " + $fc.Text)

Titulo "9. Peticiones simultaneas (tarda unos 30 segundos)"
$os = Nueva-Orden $token $pid_ 1
$osId = [int64]$os.Data.orden_id
$cods = Facturar-Simultaneo $token $osId ([int64]$os.Data.subtotal) 5 $false
$n201 = @($cods | Where-Object { $_ -eq 201 }).Count
$n409 = @($cods | Where-Object { $_ -eq 409 }).Count
Check "5 facturas a la vez de la misma orden: 1 gana (201) y 4 reciben 409" (($n201 -eq 1) -and ($n409 -eq 4)) ("codigos: " + ($cods -join ","))
$todas = @((Invoke-Api "GET" "$FacturacionUrl/facturas" $null $token $null).Data)
$deEsa = @($todas | Where-Object { [int64]$_.orden_id -eq $osId })
Check "esa orden quedo con UNA sola factura" ($deEsa.Count -eq 1) ("facturas: " + $deEsa.Count)
foreach ($x in $deEsa) { if ($script:facturasCreadas -notcontains [int64]$x.id) { $script:facturasCreadas += [int64]$x.id } }

$os2 = Nueva-Orden $token $pid_ 1
$os2Id = [int64]$os2.Data.orden_id
$cods2 = Facturar-Simultaneo $token $os2Id ([int64]$os2.Data.subtotal) 5 $true
$a201 = @($cods2 | Where-Object { $_ -eq 201 }).Count
$a200 = @($cods2 | Where-Object { $_ -eq 200 }).Count
Check "5 peticiones a la vez con la MISMA clave: 1 crea (201) y el resto repite (200)" (($a201 -eq 1) -and (($a201 + $a200) -eq 5)) ("codigos: " + ($cods2 -join ","))
$todas = @((Invoke-Api "GET" "$FacturacionUrl/facturas" $null $token $null).Data)
$deEsa2 = @($todas | Where-Object { [int64]$_.orden_id -eq $os2Id })
Check "y tambien quedo UNA sola factura" ($deEsa2.Count -eq 1) ("facturas: " + $deEsa2.Count)
foreach ($x in $deEsa2) { if ($script:facturasCreadas -notcontains [int64]$x.id) { $script:facturasCreadas += [int64]$x.id } }

Titulo "10. Mesas: cuentas abiertas, tandas, estado LISTA y candado del total"
$tablero = Invoke-Api "GET" "$OrdenesUrl/mesas" $null $token $null
Check "GET /mesas -> 200 con las mesas del tablero" (($tablero.Status -eq 200) -and (@($tablero.Data).Count -ge 1)) ("estado " + $tablero.Status + " " + $tablero.Text)
$libre = @($tablero.Data) | Where-Object { -not $_.ocupada } | Select-Object -First 1
if ($null -eq $libre) {
  Write-Host "  No hay ninguna mesa libre: se omite esta seccion (libera una y vuelve a correr el script)." -ForegroundColor Yellow
} else {
  $M = [int]$libre.numero
  Write-Host ("  Mesa de prueba: " + $M)

  # --- cuenta abierta con varias tandas ---
  $a = Nueva-OrdenMesa $token $pid_ 1 $M $true
  Check "cuenta abierta en una mesa libre -> 201" ($a.Status -eq 201) ("estado " + $a.Status + " " + $a.Text)
  $aId = [int64]$a.Data.orden_id
  $precio = [int64]$a.Data.subtotal
  $m1 = Obtener-Mesa $token $M
  Check "la mesa aparece ocupada con esa orden y 1 linea" (($m1.Data.ocupada -eq $true) -and ([int64]$m1.Data.orden.id -eq $aId) -and (@($m1.Data.orden.detalle).Count -eq 1))
  Check "otra orden en la misma mesa -> 409" ((Nueva-OrdenMesa $token $pid_ 1 $M $true).Status -eq 409)
  $t2 = Agregar-Productos $token $aId $pid_ 2
  Check "agregar productos (tanda 2) -> 201" ($t2.Status -eq 201) ("estado " + $t2.Status + " " + $t2.Text)
  Check "es la tanda 2 y el subtotal paso a 3 unidades" (($t2.Data.ronda -eq 2) -and ([int64]$t2.Data.subtotal -eq (3 * $precio))) ("ronda " + $t2.Data.ronda + ", subtotal " + $t2.Data.subtotal)
  $m2 = Obtener-Mesa $token $M
  Check "el tablero ve 2 lineas y 2 tandas" ((@($m2.Data.orden.detalle).Count -eq 2) -and ([int]$m2.Data.orden.rondas -eq 2))
  Check "marcar LISTA -> 200" ((Cambiar-Estado $token $aId "LISTA").Status -eq 200)
  $t3 = Agregar-Productos $token $aId $pid_ 1
  Check "agregar a una orden LISTA -> 201 y vuelve a PENDIENTE" (($t3.Status -eq 201) -and ($t3.Data.estado -eq "PENDIENTE")) ("estado " + $t3.Status + " " + $t3.Data.estado)
  Check "cancelar una cuenta con varias tandas -> 409" ((Cambiar-Estado $token $aId "CANCELADA").Status -eq 409)
  Check "cuenta abierta: entregar sin pagar -> 200" ((Cambiar-Estado $token $aId "ENTREGADA").Status -eq 200)
  $t4 = Agregar-Productos $token $aId $pid_ 1
  Check "agregar a una orden ENTREGADA sin pagar -> 201 y vuelve a PENDIENTE" (($t4.Status -eq 201) -and ($t4.Data.estado -eq "PENDIENTE")) ("estado " + $t4.Status + " " + $t4.Data.estado)
  Check "entregar de nuevo -> 200" ((Cambiar-Estado $token $aId "ENTREGADA").Status -eq 200)
  $fa = Facturar-Todo $token $aId
  Check "cobrar la cuenta abierta ya entregada -> 201" ($fa.Status -eq 201) ("estado " + $fa.Status + " " + $fa.Text)
  $aFin = Obtener-Orden $token $aId
  Check "queda ENTREGADA y PAGADA" (($aFin.Data.estado -eq "ENTREGADA") -and ($aFin.Data.estado_pago -eq "PAGADA")) ("estado=" + $aFin.Data.estado + " pago=" + $aFin.Data.estado_pago)
  Check "la mesa quedo libre" ((Obtener-Mesa $token $M).Data.ocupada -eq $false)
  Check "agregar productos a una orden pagada -> 409" ((Agregar-Productos $token $aId $pid_ 1).Status -eq 409)

  # --- pedido que paga primero (ficha) ---
  $b = Nueva-OrdenMesa $token $pid_ 1 $M $false
  Check "pedido que paga primero en la mesa recien liberada -> 201" ($b.Status -eq 201) ("estado " + $b.Status + " " + $b.Text)
  $bId = [int64]$b.Data.orden_id
  Check "sin pagar: entregar -> 409" ((Cambiar-Estado $token $bId "ENTREGADA").Status -eq 409)
  Check "marcar LISTA -> 200" ((Cambiar-Estado $token $bId "LISTA").Status -eq 200)
  Check "sin pagar y LISTA: entregar -> 409" ((Cambiar-Estado $token $bId "ENTREGADA").Status -eq 409)
  $fb = Facturar-Todo $token $bId
  Check "cobrar -> 201" ($fb.Status -eq 201) ("estado " + $fb.Status + " " + $fb.Text)
  $bPag = Obtener-Orden $token $bId
  Check "pagada pero sin entregar: sigue LISTA" (($bPag.Data.estado -eq "LISTA") -and ($bPag.Data.estado_pago -eq "PAGADA")) ("estado=" + $bPag.Data.estado + " pago=" + $bPag.Data.estado_pago)
  Check "la mesa sigue ocupada hasta entregar (otra orden -> 409)" ((Nueva-OrdenMesa $token $pid_ 1 $M $false).Status -eq 409)
  Check "agregar productos a un pedido pagado -> 409" ((Agregar-Productos $token $bId $pid_ 1).Status -eq 409)
  Check "entregar -> 200" ((Cambiar-Estado $token $bId "ENTREGADA").Status -eq 200)
  Check "la mesa quedo libre" ((Obtener-Mesa $token $M).Data.ocupada -eq $false)

  # --- candado del total: cobrar un subtotal que ya cambio ---
  $c = Nueva-OrdenMesa $token $pid_ 1 $M $true
  Check "nueva cuenta abierta -> 201" ($c.Status -eq 201) ("estado " + $c.Status + " " + $c.Text)
  $cId = [int64]$c.Data.orden_id
  $s1 = [int64]$c.Data.subtotal
  $null = Agregar-Productos $token $cId $pid_ 1
  if ($ClaveInterna) {
    $viejo = Invoke-Api "PATCH" "$OrdenesUrl/ordenes/$cId/pago" @{ estado_pago = "PAGADA"; subtotal = $s1 } $token $null $ClaveInterna
    Check "cobrar con el subtotal viejo (ya agregaron productos) -> 409" ($viejo.Status -eq 409) ("estado " + $viejo.Status + " " + $viejo.Text)
  } else {
    Write-Host "  (omitido: el candado del total se prueba llamando a ordenes directo y no se encontro INTERNAL_KEY; pasala con -ClaveInterna o agregala al .env)" -ForegroundColor Yellow
  }
  Check "y la orden sigue sin pagar" ((Obtener-Orden $token $cId).Data.estado_pago -eq "PENDIENTE")
  $fc2 = Facturar-Todo $token $cId
  Check "cobrar con el total actual -> 201" ($fc2.Status -eq 201) ("estado " + $fc2.Status + " " + $fc2.Text)
  $fcDet = Invoke-Api "GET" "$FacturacionUrl/facturas/$($fc2.Data.factura_id)" $null $token $null
  Check "la factura guardo el subtotal completo (2 unidades)" ([int64]$fcDet.Data.subtotal -eq (2 * $s1)) ("subtotal factura: " + $fcDet.Data.subtotal)
  Check "entregar -> 200" ((Cambiar-Estado $token $cId "ENTREGADA").Status -eq 200)
  Check "la mesa quedo libre" ((Obtener-Mesa $token $M).Data.ocupada -eq $false)

  # --- cancelar ---
  $d = Nueva-OrdenMesa $token $pid_ 1 $M $true
  Check "otra cuenta abierta -> 201" ($d.Status -eq 201) ("estado " + $d.Status + " " + $d.Text)
  $dId = [int64]$d.Data.orden_id
  Check "cancelar una cuenta de una sola tanda -> 200" ((Cambiar-Estado $token $dId "CANCELADA").Status -eq 200)
  Check "la mesa quedo libre" ((Obtener-Mesa $token $M).Data.ocupada -eq $false)
}

Check "mesa que no existe (99) -> 404" ((Nueva-OrdenMesa $token $pid_ 1 99 $false).Status -eq 404)
Check "mesa 0 -> 400" ((Nueva-OrdenMesa $token $pid_ 1 0 $false).Status -eq 400)
Check "cuenta abierta sin mesa -> 400" ((Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = $pid_; cantidad = 1 }); paga_al_final = $true } $token $null).Status -eq 400)
Check "agregar productos a una orden que no existe -> 404" ((Agregar-Productos $token 99999999 $pid_ 1).Status -eq 404)
Check "GET /ordenes?estado=PENDIENTE,LISTA -> 200" ((Invoke-Api "GET" "$OrdenesUrl/ordenes?estado=PENDIENTE,LISTA" $null $token $null).Status -eq 200)
Check "GET /ordenes?estado=INVENTADO -> 400" ((Invoke-Api "GET" "$OrdenesUrl/ordenes?estado=INVENTADO" $null $token $null).Status -eq 400)
Check "GET /mesas/999 -> 404" ((Obtener-Mesa $token 999).Status -eq 404)

Titulo "11. Panel de administracion: productos, usuarios, mesas y ventas"
$lista = Invoke-Api "GET" "$ProductosUrl/productos" $null $token $null
Check "los productos traen el campo disponible" ($null -ne (@($lista.Data)[0].PSObject.Properties["disponible"])) "Falta la columna: aplica la migracion 003"

# --- productos ---
$np = Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ prueba del panel"; precio = 12345; categoria = "Extras"; descripcion = "se borra al final"; imagen = "" } $token $null
Check "crear producto (ADMIN) -> 201" ($np.Status -eq 201) ("estado " + $np.Status + " " + $np.Text)
if ($np.Status -eq 201) {
  $npId = [int]$np.Data.producto.id
  Check "precio con decimales -> 400" ((Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ x"; precio = 100.5; categoria = "Extras" } $token $null).Status -eq 400)
  Check "precio 0 -> 400" ((Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ x"; precio = 0; categoria = "Extras" } $token $null).Status -eq 400)
  Check "categoria inventada -> 400" ((Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ x"; precio = 100; categoria = "Otra" } $token $null).Status -eq 400)
  Check "editar sin ningun campo -> 400" ((Invoke-Api "PATCH" "$ProductosUrl/productos/$npId" @{} $token $null).Status -eq 400)
  Check "editar un producto que no existe -> 404" ((Invoke-Api "PATCH" "$ProductosUrl/productos/99999999" @{ precio = 500 } $token $null).Status -eq 404)
  Check "cambiar el precio -> 200" ((Invoke-Api "PATCH" "$ProductosUrl/productos/$npId" @{ precio = 15000 } $token $null).Status -eq 200)
  Check "el precio quedo en 15000" ([int](Invoke-Api "GET" "$ProductosUrl/productos/$npId" $null $token $null).Data.precio -eq 15000)
  Check "marcar agotado -> 200" ((Invoke-Api "PATCH" "$ProductosUrl/productos/$npId" @{ disponible = $false } $token $null).Status -eq 200)
  Check "queda con disponible = 0" ([int](Invoke-Api "GET" "$ProductosUrl/productos/$npId" $null $token $null).Data.disponible -eq 0)
  $oa = Nueva-Orden $token $npId 1
  Check "pedir un producto agotado -> 409" ($oa.Status -eq 409) ("estado " + $oa.Status + " " + $oa.Text)
  Check "volver a venderlo -> 200" ((Invoke-Api "PATCH" "$ProductosUrl/productos/$npId" @{ disponible = $true } $token $null).Status -eq 200)
  $ob = Nueva-Orden $token $npId 1
  Check "ya disponible, se puede pedir -> 201" ($ob.Status -eq 201) ("estado " + $ob.Status + " " + $ob.Text)
  if ($ob.Status -eq 201) { $null = Cambiar-Estado $token ([int64]$ob.Data.orden_id) "CANCELADA" }
  Check "eliminar el producto de prueba -> 200" ((Invoke-Api "DELETE" "$ProductosUrl/productos/$npId" $null $token $null).Status -eq 200)
  Check "ya no existe (GET -> 404)" ((Invoke-Api "GET" "$ProductosUrl/productos/$npId" $null $token $null).Status -eq 404)
  Check "eliminarlo otra vez -> 404" ((Invoke-Api "DELETE" "$ProductosUrl/productos/$npId" $null $token $null).Status -eq 404)
}

# --- usuarios y permisos (un CAJERO de prueba) ---
$correoCj = "cajero.prueba.panel@perrones.local"
$passCj = "Cajero123!"
$cjId = 0
$uc = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Panel"; correo = $correoCj; telefono = "3000000000"; password = $passCj; rol = "CAJERO" } $token $null
if ($uc.Status -eq 201) {
  $cjId = [int]$uc.Data.insertId
} else {
  # quedo de una prueba anterior que se corto: se reutiliza
  $previo = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoCj } | Select-Object -First 1
  if ($previo) { $cjId = [int]$previo.id }
}
Check "crear usuario CAJERO (ADMIN) -> 201" ($uc.Status -eq 201) ("estado " + $uc.Status + " " + $uc.Text)
Check "contrasena floja al crear usuario -> 400" ((Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Panel"; correo = "otro.prueba.panel@perrones.local"; telefono = "3000000001"; password = "abc"; rol = "CAJERO" } $token $null).Status -eq 400)
$lc = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoCj; password = $passCj } $null $null
Check "el cajero inicia sesion" (($lc.Status -eq 200) -and ($lc.Data.rol -eq "CAJERO")) ("estado " + $lc.Status + " " + $lc.Text)
if (($lc.Status -eq 200) -and $lc.Data.token) {
  $tc = $lc.Data.token
  Check "cajero: ver productos -> 200" ((Invoke-Api "GET" "$ProductosUrl/productos" $null $tc $null).Status -eq 200)
  # Estas pruebas usan datos invalidos o inexistentes a proposito: si el permiso fallara
  # no se danya nada real (daria 400 o 404 en vez de 403 y la prueba marcaria FALLA).
  Check "cajero: crear producto -> 403" ((Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ no"; precio = 0; categoria = "Extras" } $tc $null).Status -eq 403)
  Check "cajero: editar producto -> 403" ((Invoke-Api "PATCH" "$ProductosUrl/productos/99999999" @{ disponible = $true } $tc $null).Status -eq 403)
  Check "cajero: borrar producto -> 403" ((Invoke-Api "DELETE" "$ProductosUrl/productos/99999999" $null $tc $null).Status -eq 403)
  Check "cajero: ver usuarios -> 403" ((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $tc $null).Status -eq 403)
  Check "cajero: crear usuario -> 403" ((Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "No"; apellido = "No"; correo = "no@perrones.local"; telefono = "1"; password = "abc"; rol = "CAJERO" } $tc $null).Status -eq 403)
  Check "cajero: cambiar la cantidad de mesas -> 403" ((Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = 0 } $tc $null).Status -eq 403)
  Check "cajero: resumen de ventas -> 403" ((Invoke-Api "GET" "$FacturacionUrl/reportes/resumen" $null $tc $null).Status -eq 403)
  Check "cajero: ver el tablero de mesas -> 200" ((Invoke-Api "GET" "$OrdenesUrl/mesas" $null $tc $null).Status -eq 200)
  # Un cajero no puede saltarse a facturacion hablando directo con ordenes (ordenes inexistentes a proposito)
  Check "cajero: marcar un pedido como pagado directo (sin factura) -> 403" ((Invoke-Api "PATCH" "$OrdenesUrl/ordenes/99999999/pago" @{ estado_pago = "PAGADA" } $tc $null).Status -eq 403)
  Check "cajero: cambiar un producto directo (sin cobrar la diferencia) -> 403" ((Invoke-Api "POST" "$OrdenesUrl/ordenes/99999999/cambiar-producto" @{ detalle_id = 1; producto_id = 1; referencia = "prueba-cajero-1" } $tc $null).Status -eq 403)
  Check "cajero: anular un pedido directo -> 403" ((Invoke-Api "POST" "$OrdenesUrl/ordenes/99999999/anular" @{} $tc $null).Status -eq 403)
  # Cada cajero solo ve las facturas que cobro el
  $facAjena = @((Invoke-Api "GET" "$FacturacionUrl/facturas" $null $token $null).Data) | Where-Object { [string]$_.usuario_id -ne [string]$cjId } | Select-Object -First 1
  if ($facAjena) {
    Check "cajero: ver una factura que cobro otro -> 403" ((Invoke-Api "GET" "$FacturacionUrl/facturas/$($facAjena.id)" $null $tc $null).Status -eq 403)
  }
  $listaCj = Invoke-Api "GET" "$FacturacionUrl/facturas" $null $tc $null
  Check "cajero: la lista de facturas solo trae las suyas" (($listaCj.Status -eq 200) -and (@(@($listaCj.Data) | Where-Object { [string]$_.usuario_id -ne [string]$cjId }).Count -eq 0)) ("estado " + $listaCj.Status)
  $oc = Nueva-Orden $tc $pid_ 1
  Check "cajero: tomar un pedido -> 201" ($oc.Status -eq 201) ("estado " + $oc.Status + " " + $oc.Text)
  if ($oc.Status -eq 201) { $null = Cambiar-Estado $tc ([int64]$oc.Data.orden_id) "CANCELADA" }
}

# Reglas de "a si mismo": se prueban con un ADMIN de prueba (no con tu usuario real)
$correoAd = "admin.prueba.panel@perrones.local"
$passAd = "Admin123!"
$adId = 0
$ua = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "PruebaAdmin"; apellido = "Panel"; correo = $correoAd; telefono = "3000000002"; password = $passAd; rol = "ADMIN" } $token $null
if ($ua.Status -eq 201) {
  $adId = [int]$ua.Data.insertId
} else {
  $previoAd = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoAd } | Select-Object -First 1
  if ($previoAd) { $adId = [int]$previoAd.id }
}
Check "crear un segundo ADMIN de prueba -> 201" ($ua.Status -eq 201) ("estado " + $ua.Status + " " + $ua.Text)
$la = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoAd; password = $passAd } $null $null
if (($la.Status -eq 200) -and $la.Data.token) {
  $ta = $la.Data.token
  Check "un ADMIN no puede eliminarse a si mismo -> 400" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$adId" $null $ta $null).Status -eq 400)
  Check "un ADMIN no puede quitarse el rol -> 400" ((Invoke-Api "PATCH" "$UsuariosUrl/usuarios/$adId" @{ rol = "CAJERO" } $ta $null).Status -eq 400)
  Check "un ADMIN si puede ver el resumen de ventas -> 200" ((Invoke-Api "GET" "$FacturacionUrl/reportes/resumen" $null $ta $null).Status -eq 200)
} else {
  Check "el ADMIN de prueba inicia sesion" $false ("estado " + $la.Status + " " + $la.Text)
}
if ($adId -gt 0) {
  Check "eliminar el ADMIN de prueba -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$adId" $null $token $null).Status -eq 200)
}
if ($cjId -gt 0) {
  Check "eliminar el usuario de prueba -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$cjId" $null $token $null).Status -eq 200)
  Check "eliminarlo otra vez -> 404" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$cjId" $null $token $null).Status -eq 404)
}

# --- sesiones y bloqueo de login (un CAJERO de prueba) ---
# Si tienes configurado el aviso por correo (ALERTA_CORREO y SMTP_* en .env), esta seccion hace que
# llegue UN correo de aviso de bloqueo (de una cuenta de prueba).
function Carga-Token($t) {
  $p = ([string]$t).Split(".")[1].Replace("-", "+").Replace("_", "/")
  while ($p.Length % 4) { $p += "=" }
  return ([System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p)) | ConvertFrom-Json)
}
$correoSe = "cajero.sesion.prueba@perrones.local"
$passSe = "Cajero123!"
$seId = 0
$us = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Sesion"; correo = $correoSe; telefono = "3000000003"; password = $passSe; rol = "CAJERO" } $token $null
if ($us.Status -eq 201) {
  $seId = [int]$us.Data.insertId
} else {
  $previoSe = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoSe } | Select-Object -First 1
  if ($previoSe) { $seId = [int]$previoSe.id; $null = Invoke-Api "POST" "$UsuariosUrl/usuarios/$seId/desbloquear" $null $token $null }
}
Check "crear el cajero de la prueba de sesiones" ($seId -gt 0) ("estado " + $us.Status + " " + $us.Text)
if ($seId -gt 0) {
  $l1 = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoSe; password = $passSe } $null $null
  Check "login correcto -> 200 con token" (($l1.Status -eq 200) -and $l1.Data.token) ("estado " + $l1.Status + " " + $l1.Text)
  if (($l1.Status -eq 200) -and $l1.Data.token) {
    $t1 = $l1.Data.token
    $c1 = Carga-Token $t1
    Check "el token trae sid y dura 15 minutos o menos" (($c1.sid) -and (($c1.exp - $c1.iat) -le 900)) ("exp-iat = " + ($c1.exp - $c1.iat))
    $r1 = Invoke-Api "POST" "$UsuariosUrl/usuarios/renovar" $null $t1 $null
    Check "renovar la sesion -> 200 con token nuevo y el mismo rol" (($r1.Status -eq 200) -and $r1.Data.token -and ($r1.Data.rol -eq "CAJERO")) ("estado " + $r1.Status + " " + $r1.Text)
    Check "renovar sin token -> 401" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/renovar" $null $null $null).Status -eq 401)
    Check "el cajero no puede desbloquear usuarios -> 403" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/$seId/desbloquear" $null $t1 $null).Status -eq 403)
  }

  # Bloqueo por intentos fallidos: se sigue con clave mala hasta que responda 429
  $bloqueadoEn = 0
  for ($i = 1; $i -le 12; $i++) {
    $m = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoSe; password = "ClaveMala$i!" } $null $null
    if ($m.Status -eq 429) { $bloqueadoEn = $i; break }
    if ($m.Status -ne 401) { break }
  }
  Check "clave mala repetida: se bloquea la cuenta (429)" ($bloqueadoEn -gt 0) ("ultimo estado " + $m.Status + " " + $m.Text)
  Check "no se bloquea antes del tercer intento" ($bloqueadoEn -ge 3) ("se bloqueo en el intento " + $bloqueadoEn)
  Check "el mensaje habla de minutos" (($bloqueadoEn -gt 0) -and ([string]$m.Data.error -match "minuto")) $m.Text
  $lb = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoSe; password = $passSe } $null $null
  Check "bloqueada: ni con la clave correcta entra (429)" ($lb.Status -eq 429) ("estado " + $lb.Status + " " + $lb.Text)
  $lista = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { [int]$_.id -eq $seId } | Select-Object -First 1
  Check "el ADMIN ve el usuario como bloqueado" (($lista) -and ([int]$lista.bloqueado_segundos -gt 0)) ($lista | ConvertTo-Json -Compress)

  # Un correo que no existe se comporta igual (no delata si la cuenta existe)
  $fantasma = "fantasma.sesion.prueba@perrones.local"
  $fa = $null; $fBloq = 0
  for ($i = 1; $i -le 12; $i++) {
    $fa = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $fantasma; password = "ClaveMala$i!" } $null $null
    if ($fa.Status -eq 429) { $fBloq = $i; break }
    if ($fa.Status -ne 401) { break }
  }
  Check "un correo que no existe tambien se bloquea, en el mismo intento" ($fBloq -eq $bloqueadoEn) ("fantasma: $fBloq, real: $bloqueadoEn")

  $d = Invoke-Api "POST" "$UsuariosUrl/usuarios/$seId/desbloquear" $null $token $null
  Check "el ADMIN desbloquea al usuario -> 200" ($d.Status -eq 200) ("estado " + $d.Status + " " + $d.Text)
  Check "desbloquear un usuario que no existe -> 404" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/99999999/desbloquear" $null $token $null).Status -eq 404)
  $l2 = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoSe; password = $passSe } $null $null
  Check "desbloqueado: vuelve a entrar con la clave correcta" (($l2.Status -eq 200) -and $l2.Data.token) ("estado " + $l2.Status + " " + $l2.Text)

  if (($l2.Status -eq 200) -and $l2.Data.token) {
    $t2 = $l2.Data.token
    Check "cerrar sesion -> 200" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/logout" $null $t2 $null).Status -eq 200)
    Check "con la sesion cerrada ya no se puede renovar (401)" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/renovar" $null $t2 $null).Status -eq 401)
  }
  if ($t1) {
    Check "otra sesion del mismo usuario sigue renovando" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/renovar" $null $t1 $null).Status -eq 200)
    # Cambiar la clave cierra todas sus sesiones
    $nuevaPass = "ClaveNueva123!"
    Check "el ADMIN cambia la clave del cajero -> 200" ((Invoke-Api "PATCH" "$UsuariosUrl/usuarios/$seId" @{ password = $nuevaPass } $token $null).Status -eq 200)
    Check "cambiada la clave, su sesion abierta ya no renueva (401)" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/renovar" $null $t1 $null).Status -eq 401)
    Check "la clave vieja ya no entra (401)" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoSe; password = $passSe } $null $null).Status -eq 401)
    $l3 = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoSe; password = $nuevaPass } $null $null
    Check "la clave nueva si entra" (($l3.Status -eq 200) -and $l3.Data.token) ("estado " + $l3.Status + " " + $l3.Text)
    if (($l3.Status -eq 200) -and $l3.Data.token) {
      $t3 = $l3.Data.token
      Check "eliminar al usuario -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$seId" $null $token $null).Status -eq 200)
      Check "usuario eliminado: su sesion ya no renueva (401)" ((Invoke-Api "POST" "$UsuariosUrl/usuarios/renovar" $null $t3 $null).Status -eq 401)
    }
  }
  # por si la prueba se corto a medias: se asegura que no quede el usuario
  $null = Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$seId" $null $token $null
}

# --- rol MESERO (un mesero de prueba): solo toma pedidos de mesa ---
$correoMe = "mesero.prueba.panel@perrones.local"
$passMe = "Mesero123!"
$meId = 0
$um = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "PruebaMesero"; apellido = "Panel"; correo = $correoMe; telefono = "3000000004"; password = $passMe; rol = "MESERO" } $token $null
if ($um.Status -eq 201) {
  $meId = [int]$um.Data.insertId
} else {
  $previoMe = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoMe } | Select-Object -First 1
  if ($previoMe) { $meId = [int]$previoMe.id }
}
Check "crear un usuario MESERO (ADMIN) -> 201" ($um.Status -eq 201) ("estado " + $um.Status + " " + $um.Text)
Check "un rol que no existe al crear usuario -> 400" ((Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Panel"; correo = "rol.malo.panel@perrones.local"; telefono = "3000000005"; password = "Mesero123!"; rol = "COCINERO" } $token $null).Status -eq 400)
$lm = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoMe; password = $passMe } $null $null
Check "el mesero inicia sesion con rol MESERO" (($lm.Status -eq 200) -and ($lm.Data.rol -eq "MESERO")) ("estado " + $lm.Status + " " + $lm.Text)
if (($lm.Status -eq 200) -and $lm.Data.token) {
  $tm = $lm.Data.token
  Check "mesero: ver productos -> 200" ((Invoke-Api "GET" "$ProductosUrl/productos" $null $tm $null).Status -eq 200)
  Check "mesero: ver el tablero de mesas -> 200" ((Invoke-Api "GET" "$OrdenesUrl/mesas" $null $tm $null).Status -eq 200)
  Check "mesero: crear producto -> 403" ((Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ no"; precio = 0; categoria = "Extras" } $tm $null).Status -eq 403)
  Check "mesero: ver usuarios -> 403" ((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $tm $null).Status -eq 403)
  # Nada de caja: ni cobrar, ni facturas, ni turnos, ni solicitudes (el permiso se revisa antes que los datos)
  Check "mesero: cobrar -> 403" ((Invoke-Api "POST" "$FacturacionUrl/facturas" @{ orden_id = 99999999; propina = 0; pagos = @() } $tm ([guid]::NewGuid().ToString())).Status -eq 403)
  Check "mesero: ver facturas -> 403" ((Invoke-Api "GET" "$FacturacionUrl/facturas" $null $tm $null).Status -eq 403)
  Check "mesero: ver su turno -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tm $null).Status -eq 403)
  Check "mesero: abrir un turno -> 403" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 0 } $tm $null).Status -eq 403)
  Check "mesero: ver las solicitudes de devolucion -> 403" ((Invoke-Api "GET" "$FacturacionUrl/solicitudes" $null $tm $null).Status -eq 403)
  Check "mesero: lista de pedidos de caja -> 403" ((Invoke-Api "GET" "$OrdenesUrl/ordenes" $null $tm $null).Status -eq 403)
  Check "mesero: pedidos abiertos (cierre de turno) -> 403" ((Invoke-Api "GET" "$OrdenesUrl/ordenes/abiertas" $null $tm $null).Status -eq 403)
  # El mesero solo toma pedidos si hay un turno de caja abierto (esta prueba abre uno para el ADMIN al empezar)
  $ta = Invoke-Api "GET" "$OrdenesUrl/turno-abierto" $null $tm $null
  Check "mesero: con el turno del ADMIN abierto, /turno-abierto dice true" (($ta.Status -eq 200) -and ($ta.Data.abierto -eq $true)) ("estado " + $ta.Status + " " + $ta.Text)
  Check "mesero: pedido sin mesa (venta de mostrador) -> 403" ((Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = $pid_; cantidad = 1 }) } $tm $null).Status -eq 403)

  $mesasMe = @((Invoke-Api "GET" "$OrdenesUrl/mesas" $null $tm $null).Data)
  $libreMe = $mesasMe | Where-Object { -not $_.ocupada } | Select-Object -First 1
  if ($libreMe) {
    $N = [int]$libreMe.numero
    Check "mesero: pedido de mesa pagando primero -> 403" ((Nueva-OrdenMesa $tm $pid_ 1 $N $false).Status -eq 403)
    # El pedido lleva una nota ("sin cebolla"): la guarda el servidor para que la cajera la vea
    $om = Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = $pid_; cantidad = 1; sin = @("Cebolla", "Salsa") }); mesa = $N; paga_al_final = $true } $tm $null
    if ($om.Status -eq 201) { $script:ordenesCreadas += [int64]$om.Data.orden_id }
    Check "mesero: toma un pedido de mesa a cuenta abierta (con notas) -> 201" ($om.Status -eq 201) ("estado " + $om.Status + " " + $om.Text)
    Check "notas invalidas (una lista de 13) -> 400" ((Invoke-Api "POST" "$OrdenesUrl/ordenes" @{ productos = @(@{ producto_id = $pid_; cantidad = 1; sin = @(1..13 | ForEach-Object { "nota$_" }) }); mesa = $N; paga_al_final = $true } $tm $null).Status -eq 400)
    if ($om.Status -eq 201) {
      $mm = Obtener-Mesa $tm $N
      Check "la orden guarda quien la tomo" ($mm.Data.orden.tomado_por_nombre -eq "PruebaMesero") ($mm.Text)
      $notasAd = Obtener-Mesa $token $N
      $sinGuardado = @(@($notasAd.Data.orden.detalle)[0].sin)
      Check "el ADMIN o la cajera ve las notas que puso el mesero" (($sinGuardado -contains "Cebolla") -and ($sinGuardado -contains "Salsa")) ($notasAd.Text)
      Check "la linea guarda quien tomo la tanda" (@($mm.Data.orden.detalle)[0].tomado_por_nombre -eq "PruebaMesero") ($mm.Text)
      $tn = Agregar-Productos $tm ([int64]$om.Data.orden_id) $pid_ 1
      Check "mesero: agrega una tanda a la mesa -> 201" ($tn.Status -eq 201) ("estado " + $tn.Status + " " + $tn.Text)
      # otro usuario (el admin) agrega otra tanda: queda con SU nombre
      $ta2 = Agregar-Productos $token ([int64]$om.Data.orden_id) $pid_ 1
      $mm2 = Obtener-Mesa $token $N
      $nombresTandas = @($mm2.Data.orden.detalle | ForEach-Object { [string]$_.tomado_por_nombre })
      Check "cada tanda queda con el nombre de quien la agrego (3 tandas: mesero, mesero, quien la agrego)" ((@($mm2.Data.orden.detalle).Count -eq 3) -and ($nombresTandas[0] -eq "PruebaMesero") -and ($nombresTandas[1] -eq "PruebaMesero") -and ($nombresTandas[2] -ne "PruebaMesero")) ($mm2.Text)
      Check "mesero: marcar lista -> 200" ((Cambiar-Estado $tm ([int64]$om.Data.orden_id) "LISTA").Status -eq 200)
      Check "mesero: marcar entregada una cuenta abierta -> 200" ((Cambiar-Estado $tm ([int64]$om.Data.orden_id) "ENTREGADA").Status -eq 200)
      # Para dejar la mesa libre: cancelar producto por producto (la orden tiene varias tandas)
      foreach ($linea in @($mm2.Data.orden.detalle)) {
        $null = Invoke-Api "POST" "$OrdenesUrl/ordenes/$([int64]$om.Data.orden_id)/cancelar-producto" @{ detalle_id = [int64]$linea.id; motivo = "Prueba automatica (verificar_flujo)" } $tm $null
      }
      Check "mesero: cancelar productos sin pagar (con motivo) deja la mesa libre" ((Obtener-Mesa $tm $N).Data.ocupada -eq $false)
    }
  } else {
    Write-Host "  (no hay una mesa libre: se omite la parte de tomar pedidos del mesero)" -ForegroundColor Yellow
  }
}
if ($meId -gt 0) {
  Check "eliminar al mesero de prueba -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$meId" $null $token $null).Status -eq 200)
}

# --- cantidad de mesas ---
$tm = Invoke-Api "GET" "$OrdenesUrl/mesas?todas=1" $null $token $null
Check "GET /mesas?todas=1 -> 200" ($tm.Status -eq 200) ("estado " + $tm.Status)
$activas = @($tm.Data | Where-Object { $_.activa }).Count
Check "cantidad 0 -> 400" ((Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = 0 } $token $null).Status -eq 400)
Check "cantidad 100 -> 400" ((Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = 100 } $token $null).Status -eq 400)
Check "cantidad con texto -> 400" ((Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = "abc" } $token $null).Status -eq 400)
if (($activas -ge 1) -and ($activas -lt 99)) {
  $mas = $activas + 1
  $r1 = Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = $mas } $token $null
  Check "subir a $mas mesas -> 200 y la nueva queda activa" (($r1.Status -eq 200) -and (@($r1.Data | Where-Object { $_.activa }).Count -eq $mas)) ("estado " + $r1.Status + " " + $r1.Text)
  $r2 = Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = $activas } $token $null
  Check "volver a $activas mesas -> 200" (($r2.Status -eq 200) -and (@($r2.Data | Where-Object { $_.activa }).Count -eq $activas)) ("estado " + $r2.Status + " " + $r2.Text)
  Check "el tablero vuelve a mostrar $activas mesas" (@((Invoke-Api "GET" "$OrdenesUrl/mesas" $null $token $null).Data).Count -eq $activas)
}
if ($activas -ge 2) {
  $ultima = Obtener-Mesa $token $activas
  if (-not $ultima.Data.ocupada) {
    $oo = Nueva-OrdenMesa $token $pid_ 1 $activas $true
    Check "cuenta abierta en la ultima mesa -> 201" ($oo.Status -eq 201) ("estado " + $oo.Status + " " + $oo.Text)
    $r3 = Invoke-Api "PUT" "$OrdenesUrl/mesas/cantidad" @{ cantidad = ($activas - 1) } $token $null
    Check "quitar una mesa con pedido abierto -> 409" ($r3.Status -eq 409) ("estado " + $r3.Status + " " + $r3.Text)
    Check "y la cantidad de mesas no cambio" (@((Invoke-Api "GET" "$OrdenesUrl/mesas" $null $token $null).Data).Count -eq $activas)
    if ($oo.Status -eq 201) { $null = Cambiar-Estado $token ([int64]$oo.Data.orden_id) "CANCELADA" }
  } else {
    Write-Host "  La ultima mesa esta ocupada: se omite la prueba de quitar una mesa ocupada." -ForegroundColor Yellow
  }
}

# --- resumen de ventas ---
$rv = Invoke-Api "GET" "$FacturacionUrl/reportes/resumen" $null $token $null
Check "resumen de ventas de hoy -> 200" ($rv.Status -eq 200) ("estado " + $rv.Status + " " + $rv.Text)
if ($rv.Status -eq 200) {
  $creadasHoy = @($script:facturasCreadas | Sort-Object -Unique).Count
  Check "las facturas de esta prueba aparecen en el resumen" ([int]$rv.Data.facturas -ge $creadasHoy) ("resumen: " + $rv.Data.facturas + ", creadas: " + $creadasHoy)
  $sumaMetodos = [decimal]$rv.Data.por_metodo.EFECTIVO.total + [decimal]$rv.Data.por_metodo.TARJETA.total + [decimal]$rv.Data.por_metodo.TRANSFERENCIA.total
  Check "los metodos de pago suman el total cobrado" ($sumaMetodos -eq [decimal]$rv.Data.total) ("metodos: $sumaMetodos, total: " + $rv.Data.total)
  Check "subtotal + propinas = total" (([decimal]$rv.Data.subtotal + [decimal]$rv.Data.propinas) -eq [decimal]$rv.Data.total)
  Check "la lista trae facturas" (@($rv.Data.lista).Count -ge 1)
}
Check "rango invertido -> 400" ((Invoke-Api "GET" "$FacturacionUrl/reportes/resumen?desde=2026-12-05&hasta=2026-12-01" $null $token $null).Status -eq 400)
Check "fecha invalida -> 400" ((Invoke-Api "GET" "$FacturacionUrl/reportes/resumen?desde=ayer" $null $token $null).Status -eq 400)

Titulo "12. Turnos: abrir y cerrar caja, cuadre y permisos"
$correoTu = "cajero.prueba.turnos@perrones.local"
$passTu = "Cajero123!"
$tuId = 0
$ut = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Turnos"; correo = $correoTu; telefono = "3000000002"; password = $passTu; rol = "CAJERO" } $token $null
if ($ut.Status -eq 201) {
  $tuId = [int]$ut.Data.insertId
} else {
  $previoT = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoTu } | Select-Object -First 1
  if ($previoT) { $tuId = [int]$previoT.id }
}
Check "crear cajero de prueba para turnos -> 201" ($ut.Status -eq 201) ("estado " + $ut.Status + " " + $ut.Text)
$lt = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoTu; password = $passTu } $null $null
Check "el cajero de turnos inicia sesion" (($lt.Status -eq 200) -and $lt.Data.token) ("estado " + $lt.Status + " " + $lt.Text)
if (($lt.Status -eq 200) -and $lt.Data.token) {
  $tt = $lt.Data.token
  $precio = [int64]$producto.precio
  $adminTurno = (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $token $null).Data.turno
  Check "sin token no se consulta el turno -> 401" ((Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $null $null).Status -eq 401)
  Check "el cajero aun no tiene turno" ($null -eq (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)

  # --- sin turno abierto no se cobra (pero si se puede tomar el pedido) ---
  $ot = Nueva-Orden $tt $pid_ 1
  Check "sin turno: tomar un pedido -> 201" ($ot.Status -eq 201) ("estado " + $ot.Status + " " + $ot.Text)
  if ($ot.Status -eq 201) {
    $otId = [int64]$ot.Data.orden_id
    $fs = Facturar $tt $otId @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null
    Check "sin turno: cobrar -> 409" ($fs.Status -eq 409) ("estado " + $fs.Status + " " + $fs.Text)
    Check "el error indica que falta el turno (SIN_TURNO)" ($fs.Data.codigo -eq "SIN_TURNO")
    Check "la orden sigue sin pagar" ((Obtener-Orden $tt $otId).Data.estado_pago -eq "PENDIENTE")
    Check "sin turno: cerrar turno -> 404" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{} } $tt $null).Status -eq 404)
    Check "sin turno: ver el cuadre -> 404" ((Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $tt $null).Status -eq 404)
    Check "sin turno: anotar un comprobante -> 404" ((Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 1000 } $tt $null).Status -eq 404)

    # --- abrir turno: validaciones ---
    Check "abrir sin base -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{} $tt $null).Status -eq 400)
    Check "base con decimales -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 100.5 } $tt $null).Status -eq 400)
    Check "base negativa -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = -1 } $tt $null).Status -eq 400)
    Check "billete que no existe -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ conteo = @{ "7" = 3 } } $tt $null).Status -eq 400)
    Check "cantidad negativa de billetes -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ conteo = @{ "50000" = -1 } } $tt $null).Status -eq 400)
    Check "base distinta del conteo -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 80000; conteo = @{ "50000" = 1; "20000" = 2 } } $tt $null).Status -eq 400)
    Check "los rechazos no abrieron ningun turno" ($null -eq (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)

    # --- abrir turno contando billetes: 50.000 + 2 x 20.000 + 3 x 500 = 91.500 ---
    $ab = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ conteo = @{ "50000" = 1; "20000" = 2; "500" = 3 }; nota = "prueba automatica" } $tt $null
    Check "abrir turno contando billetes y monedas -> 201" ($ab.Status -eq 201) ("estado " + $ab.Status + " " + $ab.Text)
    if ($ab.Status -eq 201) {
      $turnoId = [int64]$ab.Data.turno.id
      $script:turnosCreados += $turnoId
      Check "la base quedo en 91500 (la suma del conteo)" ([int64]$ab.Data.turno.base_efectivo -eq 91500)
      Check "abrir otro turno estando abierto -> 409" ((Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 5 } $tt $null).Status -eq 409)
      Check "mi turno abierto es ese" ([int64](Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno.id -eq $turnoId)

      # --- cobrar dentro del turno: una en efectivo y otra con tarjeta ---
      $f1 = Facturar $tt $otId @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null
      Check "con turno: cobrar en efectivo -> 201" ($f1.Status -eq 201) ("estado " + $f1.Status + " " + $f1.Text)
      $ot2 = Nueva-Orden $tt $pid_ 1
      $f2 = $null
      if ($ot2.Status -eq 201) { $f2 = Facturar $tt ([int64]$ot2.Data.orden_id) @(@{ metodo_pago = "TARJETA"; valor = $precio }) 0 $null }
      Check "con turno: cobrar con tarjeta -> 201" (($null -ne $f2) -and ($f2.Status -eq 201)) ("estado " + $f2.Status + " " + $f2.Text)

      # --- comprobantes de transferencia: se anota el valor y se suma ---
      Check "comprobante en 0 -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 0 } $tt $null).Status -eq 400)
      Check "comprobante con decimales -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 10.5 } $tt $null).Status -eq 400)
      Check "comprobante sin valor -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{} $tt $null).Status -eq 400)
      $c1 = Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 20000 } $tt $null
      Check "anotar comprobante de 20000 -> 201" (($c1.Status -eq 201) -and ([int64]$c1.Data.total -eq 20000)) ("estado " + $c1.Status + " " + $c1.Text)
      $c2 = Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 5000 } $tt $null
      $c3 = Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 1000 } $tt $null
      Check "se van sumando: 3 comprobantes = 26000" (($c3.Status -eq 201) -and ([int]$c3.Data.cantidad -eq 3) -and ([int64]$c3.Data.total -eq 26000))
      $idQuitar = [int64](@($c3.Data.lista) | Select-Object -Last 1).id
      $c4 = Invoke-Api "DELETE" "$TurnosUrl/turnos/actual/comprobantes/$idQuitar" $null $tt $null
      Check "borrar un comprobante -> quedan 2 que suman 25000" (($c4.Status -eq 200) -and ([int]$c4.Data.cantidad -eq 2) -and ([int64]$c4.Data.total -eq 25000)) ("estado " + $c4.Status + " " + $c4.Text)
      Check "borrar uno que no existe -> 404" ((Invoke-Api "DELETE" "$TurnosUrl/turnos/actual/comprobantes/99999999" $null $tt $null).Status -eq 404)
      Check "ADMIN ve los comprobantes del turno -> 2" ([int](Invoke-Api "GET" "$TurnosUrl/turnos/$turnoId/comprobantes" $null $token $null).Data.cantidad -eq 2)
      if ($adminTurno) {
        Check "cajero: ver comprobantes de otro turno -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos/$([int64]$adminTurno.id)/comprobantes" $null $tt $null).Status -eq 403)
      }

      # --- cuadre en vivo y ventas del turno ---
      $cu = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $tt $null
      Check "cuadre -> 200 con 2 facturas" (($cu.Status -eq 200) -and ([int]$cu.Data.resumen.facturas -eq 2)) ("estado " + $cu.Status + " " + $cu.Text)
      Check "cuadre: efectivo y tarjeta del turno" (([int64]$cu.Data.resumen.por_metodo.EFECTIVO.total -eq $precio) -and ([int64]$cu.Data.resumen.por_metodo.TARJETA.total -eq $precio))
      Check "cuadre: esperado con base = base + efectivo" ([int64]$cu.Data.esperado_con_base -eq (91500 + $precio))
      Check "cuadre: esperado sin base = solo efectivo" ([int64]$cu.Data.esperado_sin_base -eq $precio)
      Check "cuadre: trae los comprobantes anotados (25000)" ([int64]$cu.Data.comprobantes.total -eq 25000)
      $vt = Invoke-Api "GET" "$FacturacionUrl/reportes/turno/$turnoId" $null $tt $null
      Check "el cajero ve las ventas de su turno (2 facturas)" (($vt.Status -eq 200) -and ([int]$vt.Data.facturas -eq 2) -and ([int64]$vt.Data.total -eq (2 * $precio)))
      Check "el ADMIN ve las ventas de ese turno" ([int]((Invoke-Api "GET" "$FacturacionUrl/reportes/turno/$turnoId" $null $token $null).Data.facturas) -eq 2)
      Check "cada factura del turno trae como se pago (para filtrar por metodo)" ((@($vt.Data.lista | Where-Object { @($_.pagos).Count -ge 1 })).Count -eq 2)
      Check "una factura quedo pagada con TARJETA y otra con EFECTIVO" (((@($vt.Data.lista | Where-Object { @($_.pagos | Where-Object { $_.metodo_pago -eq "TARJETA" }).Count -ge 1 })).Count -eq 1) -and ((@($vt.Data.lista | Where-Object { @($_.pagos | Where-Object { $_.metodo_pago -eq "EFECTIVO" }).Count -ge 1 })).Count -eq 1))
      Check "por metodo: tarjeta 1 pago / 1 factura, transferencia 0" (([int]$vt.Data.por_metodo.TARJETA.pagos -eq 1) -and ([int]$vt.Data.por_metodo.TARJETA.facturas -eq 1) -and ([int]$vt.Data.por_metodo.TRANSFERENCIA.pagos -eq 0))
      $mv = Invoke-Api "GET" "$FacturacionUrl/reportes/mis-ventas" $null $tt $null
      Check "mis ventas de hoy -> 200 con al menos 2 facturas" (($mv.Status -eq 200) -and ([int]$mv.Data.facturas -ge 2))
      Check "turno con id invalido -> 400" ((Invoke-Api "GET" "$FacturacionUrl/reportes/turno/abc" $null $tt $null).Status -eq 400)

      # --- permisos ---
      Check "cajero: historial de turnos -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos" $null $tt $null).Status -eq 403)
      Check "cajero: cerrar con la ruta de admin -> 403" ((Invoke-Api "POST" "$TurnosUrl/turnos/$turnoId/cerrar" @{ conteo = @{} } $tt $null).Status -eq 403)
      Check "cajero: resumen general de ventas -> 403" ((Invoke-Api "GET" "$FacturacionUrl/reportes/resumen" $null $tt $null).Status -eq 403)
      if ($adminTurno) {
        $aid = [int64]$adminTurno.id
        Check "cajero: ver el turno de otro -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos/$aid" $null $tt $null).Status -eq 403)
        Check "cajero: no ve las ventas del turno de otro (0 facturas)" ([int](Invoke-Api "GET" "$FacturacionUrl/reportes/turno/$aid" $null $tt $null).Data.facturas -eq 0)
      }
      Check "ADMIN: ver el turno del cajero -> 200" ((Invoke-Api "GET" "$TurnosUrl/turnos/$turnoId" $null $token $null).Status -eq 200)
      Check "turno que no existe -> 404" ((Invoke-Api "GET" "$TurnosUrl/turnos/99999999" $null $token $null).Status -eq 404)

      # --- cerrar: validaciones (no deben cerrar nada) ---
      Check "cerrar sin conteo -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{} $tt $null).Status -eq 400)
      Check "cerrar con billete inexistente -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "3" = 1 } } $tt $null).Status -eq 400)
      Check "incluye_base que no es verdadero/falso -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{}; incluye_base = "si" } $tt $null).Status -eq 400)
      Check "los rechazos no cerraron el turno" ($null -ne (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)

      Check "cerrar sin decir cuanto se deja en caja -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; incluye_base = $true; datafono_total = 0 } $tt $null).Status -eq 400)
      Check "dejar mas de lo contado -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; deja_en_caja = 100001; datafono_total = 0 } $tt $null).Status -eq 400)
      Check "dejar un valor con decimales -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; deja_en_caja = 100.5; datafono_total = 0 } $tt $null).Status -eq 400)
      Check "datafono: sin el total (obligatorio) -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; incluye_base = $true; deja_en_caja = 50000 } $tt $null).Status -eq 400)
      Check "datafono: total vacio -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; incluye_base = $true; deja_en_caja = 50000; datafono_total = "" } $tt $null).Status -eq 400)
      Check "datafono: total negativo -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; deja_en_caja = 0; datafono_total = -1 } $tt $null).Status -eq 400)
      Check "datafono: total con decimales -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; deja_en_caja = 0; datafono_total = 10.5 } $tt $null).Status -eq 400)
      Check "los rechazos de deja_en_caja y datafono no cerraron el turno" ($null -ne (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)

      # --- con pedidos abiertos no se puede cerrar ---
      $cuerpoCierre = @{ conteo = @{ "100000" = 1 }; incluye_base = $true; deja_en_caja = 50000; notas = "prueba automatica"; datafono_total = $precio }
      $cb = Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" $cuerpoCierre $tt $null
      Check "con pedidos abiertos no se puede cerrar el turno -> 409 PEDIDOS_ABIERTOS" (($cb.Status -eq 409) -and ($cb.Data.codigo -eq "PEDIDOS_ABIERTOS") -and (@($cb.Data.pedidos).Count -gt 0)) ("estado " + $cb.Status + " " + $cb.Text)
      Check "el turno sigue abierto tras ese rechazo" ($null -ne (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)
      $pa = Invoke-Api "GET" "$TurnosUrl/turnos/pedidos-abiertos" $null $tt $null
      Check "el cajero puede consultar los pedidos abiertos" (($pa.Status -eq 200) -and ([int]$pa.Data.total -gt 0))
      Resolver-Abiertos $token
      Check "al entregar o cancelar todo, ya no quedan pedidos abiertos" ([int](Invoke-Api "GET" "$TurnosUrl/turnos/pedidos-abiertos" $null $tt $null).Data.total -eq 0)

      # --- cerrar con conteo: 1 billete de 100.000 contra lo esperado (con base), dejando 50.000 ---
      $esperado = 91500 + $precio
      $ci = Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{ "100000" = 1 }; incluye_base = $true; deja_en_caja = 50000; notas = "prueba automatica"; datafono_total = $precio } $tt $null
      Check "cerrar el turno -> 200 y queda CERRADO" (($ci.Status -eq 200) -and ($ci.Data.turno.estado -eq "CERRADO")) ("estado " + $ci.Status + " " + $ci.Text)
      if ($ci.Status -eq 200) {
        $tc2 = $ci.Data.turno
        Check "el cierre guardo lo esperado y lo contado" (([int64]$tc2.efectivo_esperado -eq $esperado) -and ([int64]$tc2.efectivo_contado -eq 100000))
        Check "diferencia = contado - esperado" ([int64]$tc2.diferencia -eq (100000 - $esperado))
        Check "el cierre guardo las ventas del turno" (([int]$tc2.facturas -eq 2) -and ([int64]$tc2.total_ventas -eq (2 * $precio)) -and ([int64]$tc2.ventas_tarjeta -eq $precio))
        Check "el cierre guardo las notas" ($tc2.notas -eq "prueba automatica")
        Check "el cierre guardo lo que se deja (50000) y lo que se retira (50000)" (([int64]$tc2.efectivo_deja -eq 50000) -and ([int64]$tc2.efectivo_retirado -eq 50000))
        Check "el cierre guardo los comprobantes (2 por 25000)" (([int]$tc2.comprobantes_cantidad -eq 2) -and ([int64]$tc2.comprobantes_total -eq 25000))
        Check "con comprobantes anotados no se guarda ninguna razon" ($null -eq $tc2.comprobantes_nota)
        Check "el cierre guardo el total que dijo el datafono (el precio)" ([int64]$tc2.datafono_total -eq $precio)
      }
      Check "ya no hay turno abierto" ($null -eq (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)
      Check "cerrado el turno, ya no se anotan comprobantes -> 404" ((Invoke-Api "POST" "$TurnosUrl/turnos/actual/comprobantes" @{ valor = 1000 } $tt $null).Status -eq 404)
      Check "cerrar de nuevo -> 404" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{} } $tt $null).Status -eq 404)
      $mios = Invoke-Api "GET" "$TurnosUrl/turnos/mios" $null $tt $null
      $miosEsteTurno = @(@($mios.Data) | Where-Object { [int64]$_.id -eq $turnoId })
      Check "mis turnos incluye el que cerre" (($mios.Status -eq 200) -and ($miosEsteTurno.Count -eq 1)) ("estado " + $mios.Status + " " + $mios.Text)
      $ot3 = Nueva-Orden $tt $pid_ 1
      if ($ot3.Status -eq 201) {
        $f3 = Facturar $tt ([int64]$ot3.Data.orden_id) @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null
        Check "con el turno cerrado: cobrar -> 409" (($f3.Status -eq 409) -and ($f3.Data.codigo -eq "SIN_TURNO")) ("estado " + $f3.Status + " " + $f3.Text)
        $null = Cambiar-Estado $tt ([int64]$ot3.Data.orden_id) "CANCELADA"
      }

      # --- historial del ADMIN y cierre de un turno ajeno ---
      $hist = Invoke-Api "GET" "$TurnosUrl/turnos?estado=CERRADO" $null $token $null
      $histEsteTurno = @(@($hist.Data) | Where-Object { [int64]$_.id -eq $turnoId })
      Check "ADMIN: historial de turnos cerrados -> 200 y trae el de la prueba" (($hist.Status -eq 200) -and ($histEsteTurno.Count -eq 1)) ("estado " + $hist.Status + " " + $hist.Text)
      Check "historial con estado inventado -> 400" ((Invoke-Api "GET" "$TurnosUrl/turnos?estado=XX" $null $token $null).Status -eq 400)
      Check "historial con fecha invalida -> 400" ((Invoke-Api "GET" "$TurnosUrl/turnos?desde=ayer" $null $token $null).Status -eq 400)
      $ap = Invoke-Api "GET" "$TurnosUrl/turnos/apertura" $null $tt $null
      Check "apertura: debe haber 50000 (lo que se dejo al cerrar)" (($ap.Status -eq 200) -and ([int64]$ap.Data.esperada -eq 50000)) ("estado " + $ap.Status + " " + $ap.Text)
      $sinNota = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 1000 } $tt $null
      Check "base distinta de lo que quedo y sin nota -> 400 (NOTA_REQUERIDA)" (($sinNota.Status -eq 400) -and ($sinNota.Data.codigo -eq "NOTA_REQUERIDA")) ("estado " + $sinNota.Status + " " + $sinNota.Text)
      Check "ese rechazo no abrio ningun turno" ($null -eq (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $tt $null).Data.turno)
      $ab2 = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 1000; nota = "empezo con menos, prueba automatica" } $tt $null
      Check "con una nota, deja abrir aunque no coincida -> 201" ($ab2.Status -eq 201) ("estado " + $ab2.Status + " " + $ab2.Text)
      if ($ab2.Status -eq 201) {
        $turno2 = [int64]$ab2.Data.turno.id
        $script:turnosCreados += $turno2
        Check "queda guardada la diferencia (-49000), lo esperado y la nota" (([int64]$ab2.Data.turno.diferencia_apertura -eq -49000) -and ([int64]$ab2.Data.turno.base_esperada -eq 50000) -and ($ab2.Data.turno.nota_apertura -eq "empezo con menos, prueba automatica"))
        $cierreAdmin = Invoke-Api "POST" "$TurnosUrl/turnos/$turno2/cerrar" @{ conteo = @{}; incluye_base = $false; deja_en_caja = 0; datafono_total = 0 } $token $null
        Check "ADMIN cierra el turno de otro -> 200" (($cierreAdmin.Status -eq 200) -and ($cierreAdmin.Data.turno.estado -eq "CERRADO")) ("estado " + $cierreAdmin.Status + " " + $cierreAdmin.Text)
        Check "cerrar un turno ya cerrado -> 409" ((Invoke-Api "POST" "$TurnosUrl/turnos/$turno2/cerrar" @{ conteo = @{} } $token $null).Status -eq 409)
        # lo ultimo que se dejo fue 0: abrir con 0 no pide nota
        $ab3 = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 0 } $tt $null
        Check "base igual a lo que quedo: abre sin nota y con diferencia 0" (($ab3.Status -eq 201) -and ([int64]$ab3.Data.turno.diferencia_apertura -eq 0)) ("estado " + $ab3.Status + " " + $ab3.Text)
        if ($ab3.Status -eq 201) {
          $turno3 = [int64]$ab3.Data.turno.id
          $script:turnosCreados += $turno3
          $null = Invoke-Api "POST" "$TurnosUrl/turnos/$turno3/cerrar" @{ conteo = @{}; incluye_base = $false; deja_en_caja = 0; datafono_total = 0 } $token $null
        }
      }
    }
  }
}
if ($tuId -gt 0) {
  Check "eliminar el cajero de prueba de turnos -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$tuId" $null $token $null).Status -eq 200)
}

Titulo "13. Anulaciones, cambios de metodo de pago y devoluciones"
$correoAn = "cajero.prueba.anulaciones@perrones.local"
$passAn = "Cajero123!"
$anId = 0
$ua = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Anulaciones"; correo = $correoAn; telefono = "3000000003"; password = $passAn; rol = "CAJERO" } $token $null
if ($ua.Status -eq 201) {
  $anId = [int]$ua.Data.insertId
} else {
  $previoA = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoAn } | Select-Object -First 1
  if ($previoA) { $anId = [int]$previoA.id }
}
Check "crear cajero de prueba para anulaciones -> 201" ($ua.Status -eq 201) ("estado " + $ua.Status + " " + $ua.Text)
$la = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoAn; password = $passAn } $null $null
Check "el cajero de anulaciones inicia sesion" (($la.Status -eq 200) -and $la.Data.token) ("estado " + $la.Status + " " + $la.Text)
if (($la.Status -eq 200) -and $la.Data.token) {
  $ta2 = $la.Data.token
  $precio = [int64]$producto.precio
  $base = 10000

  # Una solicitud necesita turno abierto (queda dentro de su cierre)
  Check "sin token no se ven solicitudes -> 401" ((Invoke-Api "GET" "$FacturacionUrl/solicitudes" $null $null $null).Status -eq 401)
  $abA = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = $base; nota = "prueba de anulaciones (verificar_flujo)" } $ta2 $null
  Check "el cajero abre su turno -> 201" ($abA.Status -eq 201) ("estado " + $abA.Status + " " + $abA.Text)
  if ($abA.Status -eq 201) {
    $turnoAn = [int64]$abA.Data.turno.id
    $script:turnosCreados += $turnoAn

    # Cuatro ventas: A (efectivo) se anula, B (tarjeta, 2 unidades) devuelve una, C (efectivo) cambia a transferencia, D (efectivo) se rechaza
    $oa = Nueva-Orden $ta2 $pid_ 1;  $fa = Facturar $ta2 ([int64]$oa.Data.orden_id) @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null
    $ob = Nueva-Orden $ta2 $pid_ 2;  $fb = Facturar $ta2 ([int64]$ob.Data.orden_id) @(@{ metodo_pago = "TARJETA"; valor = (2 * $precio) }) 0 $null
    $oc = Nueva-Orden $ta2 $pid_ 1;  $fc = Facturar $ta2 ([int64]$oc.Data.orden_id) @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null
    $od = Nueva-Orden $ta2 $pid_ 1;  $fd = Facturar $ta2 ([int64]$od.Data.orden_id) @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null
    Check "se cobraron las 4 ventas de prueba" (($fa.Status -eq 201) -and ($fb.Status -eq 201) -and ($fc.Status -eq 201) -and ($fd.Status -eq 201)) ("estados " + $fa.Status + "," + $fb.Status + "," + $fc.Status + "," + $fd.Status)
    if (($fa.Status -eq 201) -and ($fb.Status -eq 201) -and ($fc.Status -eq 201) -and ($fd.Status -eq 201)) {
      $facA = [int64]$fa.Data.factura_id; $facB = [int64]$fb.Data.factura_id; $facC = [int64]$fc.Data.factura_id; $facD = [int64]$fd.Data.factura_id
      $ordA = [int64]$oa.Data.orden_id
      $c0 = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
      Check "cuadre inicial: base + 3 ventas en efectivo" ([int64]$c0.Data.esperado_con_base -eq ($base + 3 * $precio)) ("esperado " + $c0.Data.esperado_con_base)

      # --- validaciones al pedir ---
      $url = "$FacturacionUrl/solicitudes"
      Check "pedir sin motivo -> 400" ((Invoke-Api "POST" $url @{ factura_id = $facA; tipo = "ANULACION"; motivo = "" } $ta2 $null).Status -eq 400)
      Check "pedir con un tipo inventado -> 400" ((Invoke-Api "POST" $url @{ factura_id = $facA; tipo = "REGALO"; motivo = "motivo de prueba" } $ta2 $null).Status -eq 400)
      Check "pedir sobre una factura que no existe -> 404" ((Invoke-Api "POST" $url @{ factura_id = 999999999; tipo = "ANULACION"; motivo = "motivo de prueba" } $ta2 $null).Status -eq 404)
      Check "cambio de metodo con pagos que no suman -> 400" ((Invoke-Api "POST" $url @{ factura_id = $facC; tipo = "CAMBIO_METODO"; motivo = "motivo de prueba"; pagos = @(@{ metodo_pago = "TRANSFERENCIA"; valor = ($precio + 1) }) } $ta2 $null).Status -eq 400)
      Check "cambio de metodo igual al actual -> 400" ((Invoke-Api "POST" $url @{ factura_id = $facC; tipo = "CAMBIO_METODO"; motivo = "motivo de prueba"; pagos = @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) } $ta2 $null).Status -eq 400)
      Check "devolucion parcial sin productos -> 400" ((Invoke-Api "POST" $url @{ factura_id = $facB; tipo = "DEVOLUCION_PARCIAL"; motivo = "motivo de prueba"; items = @() } $ta2 $null).Status -eq 400)
      Check "devolver un producto que no es de la venta -> 400" ((Invoke-Api "POST" $url @{ factura_id = $facB; tipo = "DEVOLUCION_PARCIAL"; motivo = "motivo de prueba"; items = @(@{ detalle_id = 999999999; cantidad = 1 }) } $ta2 $null).Status -eq 400)
      $detB = @((Obtener-Orden $ta2 ([int64]$ob.Data.orden_id)).Data.detalle)[0]
      Check "devolver mas unidades de las vendidas -> 409" ((Invoke-Api "POST" $url @{ factura_id = $facB; tipo = "DEVOLUCION_PARCIAL"; motivo = "motivo de prueba"; items = @(@{ detalle_id = [int64]$detB.id; cantidad = 3 }) } $ta2 $null).Status -eq 409)
      Check "las solicitudes rechazadas no dejaron rastro" (@((Invoke-Api "GET" $url $null $token $null).Data | Where-Object { @($facA, $facB, $facC) -contains [int64]$_.factura_id }).Count -eq 0)

      # --- A: anulacion completa ---
      $sa = Invoke-Api "POST" $url @{ factura_id = $facA; tipo = "ANULACION"; motivo = "Prueba: el cliente se fue sin recibir el pedido" } $ta2 $null
      Check "pedir la anulacion de A -> 201 y queda PENDIENTE" (($sa.Status -eq 201) -and ($sa.Data.solicitud.estado -eq "PENDIENTE") -and ([int64]$sa.Data.solicitud.valor_maximo -eq $precio)) ("estado " + $sa.Status + " " + $sa.Text)
      if ($sa.Status -eq 201) {
        $idSA = [int64]$sa.Data.solicitud.id
        Check "la solicitud quedo dentro del turno del cajero" ([int64]$sa.Data.solicitud.turno_id -eq $turnoAn)
        Check "otra solicitud sobre la misma venta estando pendiente -> 409" ((Invoke-Api "POST" $url @{ factura_id = $facA; tipo = "ANULACION"; motivo = "otra vez lo mismo" } $ta2 $null).Status -eq 409)
        Check "el cajero NO puede aprobar -> 403" ((Invoke-Api "POST" "$url/$idSA/aprobar" @{} $ta2 $null).Status -eq 403)
        Check "el cajero NO puede rechazar -> 403" ((Invoke-Api "POST" "$url/$idSA/rechazar" @{ nota = "no me gusta" } $ta2 $null).Status -eq 403)
        Check "no se confirma una devolucion que no esta aprobada -> 409" ((Invoke-Api "POST" "$url/$idSA/devolver" @{} $ta2 $null).Status -eq 409)
        Check "el cajero ve su solicitud en su lista" (@((Invoke-Api "GET" "${url}?estado=PENDIENTE" $null $ta2 $null).Data | Where-Object { [int64]$_.id -eq $idSA }).Count -eq 1)
        Check "el ADMIN la ve en la lista" (@((Invoke-Api "GET" "${url}?estado=PENDIENTE" $null $token $null).Data | Where-Object { [int64]$_.id -eq $idSA }).Count -eq 1)
        Check "la venta aun cuenta mientras esta pendiente (factura EMITIDA)" ((Invoke-Api "GET" "$FacturacionUrl/facturas/$facA" $null $token $null).Data.estado -eq "EMITIDA")
        Check "valor a devolver mayor al cobrado -> 400" ((Invoke-Api "POST" "$url/$idSA/aprobar" @{ valor_devolver = ($precio + 1) } $token $null).Status -eq 400)
        $apA = Invoke-Api "POST" "$url/$idSA/aprobar" @{ nota = "aprobada por la prueba" } $token $null
        Check "el ADMIN aprueba la anulacion -> 200 y hay dinero por devolver" (($apA.Status -eq 200) -and ($apA.Data.solicitud.estado -eq "APROBADA") -and ([int64]$apA.Data.solicitud.valor_devolver -eq $precio) -and $apA.Data.solicitud.por_devolver) ("estado " + $apA.Status + " " + $apA.Text)
        Check "la factura A quedo ANULADA" ((Invoke-Api "GET" "$FacturacionUrl/facturas/$facA" $null $token $null).Data.estado -eq "ANULADA")
        $ordAn = (Obtener-Orden $token $ordA).Data
        Check "la orden A quedo CANCELADA y sigue PAGADA (no se cobra de nuevo)" (($ordAn.estado -eq "CANCELADA") -and ($ordAn.estado_pago -eq "PAGADA")) ("estado " + $ordAn.estado + " / " + $ordAn.estado_pago)
        Check "aprobar dos veces -> 409" ((Invoke-Api "POST" "$url/$idSA/aprobar" @{} $token $null).Status -eq 409)
        Check "pedir otra solicitud sobre una factura anulada -> 409" ((Invoke-Api "POST" $url @{ factura_id = $facA; tipo = "ANULACION"; motivo = "ya estaba anulada" } $ta2 $null).Status -eq 409)
        Check "la orden anulada no se puede volver a pagar -> 409" ((Facturar $ta2 $ordA @(@{ metodo_pago = "EFECTIVO"; valor = $precio }) 0 $null).Status -eq 409)
        Check "al anular, el efectivo esperado aun NO baja (falta confirmar la devolucion)" ([int64](Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null).Data.esperado_con_base -eq ($base + 3 * $precio))
        Check "el cajero ve la devolucion por hacer" (@((Invoke-Api "GET" "${url}?por_devolver=1" $null $ta2 $null).Data | Where-Object { [int64]$_.id -eq $idSA }).Count -eq 1)
        Check "metodo de devolucion inventado -> 400" ((Invoke-Api "POST" "$url/$idSA/devolver" @{ metodo_devolucion = "CHEQUE" } $ta2 $null).Status -eq 400)
        $dvA = Invoke-Api "POST" "$url/$idSA/devolver" @{ metodo_devolucion = "EFECTIVO" } $ta2 $null
        Check "el cajero confirma que ya devolvio el dinero -> 200" (($dvA.Status -eq 200) -and $dvA.Data.solicitud.devuelto -and ([int64]$dvA.Data.solicitud.devuelto_turno_id -eq $turnoAn)) ("estado " + $dvA.Status + " " + $dvA.Text)
        Check "confirmar dos veces -> 409 (no se descuenta dos veces)" ((Invoke-Api "POST" "$url/$idSA/devolver" @{} $ta2 $null).Status -eq 409)
        $c1 = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
        Check "ahora el efectivo esperado bajo lo devuelto (base + 2 ventas)" ([int64]$c1.Data.esperado_con_base -eq ($base + 2 * $precio)) ("esperado " + $c1.Data.esperado_con_base)
        Check "el cuadre muestra la devolucion en efectivo" ([int64]$c1.Data.resumen.devoluciones.por_metodo.EFECTIVO.total -eq $precio)
        Check "las ventas del turno siguen completas (la devolucion no las borra)" (([int64]$c1.Data.resumen.facturas -eq 4) -and ([int64]$c1.Data.resumen.por_metodo.EFECTIVO.total -eq (3 * $precio)))
        $listaTurno = @((Invoke-Api "GET" "$FacturacionUrl/reportes/turno/$turnoAn" $null $ta2 $null).Data.lista)
        Check "en la lista de ventas, A aparece ANULADA" ((@($listaTurno | Where-Object { [int64]$_.id -eq $facA })[0]).estado -eq "ANULADA")
      }

      # --- B: devolucion parcial de una de las 2 unidades, pagada con tarjeta ---
      $sb = Invoke-Api "POST" $url @{ factura_id = $facB; tipo = "DEVOLUCION_PARCIAL"; motivo = "Prueba: una unidad llego en mal estado"; items = @(@{ detalle_id = [int64]$detB.id; cantidad = 1 }) } $ta2 $null
      Check "pedir devolver 1 de 2 unidades -> 201 por el valor de una" (($sb.Status -eq 201) -and ([int64]$sb.Data.solicitud.valor_maximo -eq $precio)) ("estado " + $sb.Status + " " + $sb.Text)
      if ($sb.Status -eq 201) {
        $idSB = [int64]$sb.Data.solicitud.id
        $apB = Invoke-Api "POST" "$url/$idSB/aprobar" @{} $token $null
        Check "el ADMIN aprueba la devolucion parcial -> 200" ($apB.Status -eq 200) ("estado " + $apB.Status + " " + $apB.Text)
        Check "la factura B sigue EMITIDA (solo se devolvio una parte)" ((Invoke-Api "GET" "$FacturacionUrl/facturas/$facB" $null $token $null).Data.estado -eq "EMITIDA")
        Check "la orden B no cambia" ((Obtener-Orden $token ([int64]$ob.Data.orden_id)).Data.estado -ne "CANCELADA")
        $dvB = Invoke-Api "POST" "$url/$idSB/devolver" @{ metodo_devolucion = "TARJETA" } $ta2 $null
        Check "el cajero confirma la devolucion por tarjeta -> 200" ($dvB.Status -eq 200) ("estado " + $dvB.Status + " " + $dvB.Text)
        $c2 = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
        Check "la devolucion por tarjeta no mueve el efectivo esperado" ([int64]$c2.Data.esperado_con_base -eq ($base + 2 * $precio))
        Check "el cuadre muestra lo devuelto por tarjeta (para comparar con el datafono)" ([int64]$c2.Data.resumen.devoluciones.por_metodo.TARJETA.total -eq $precio)
        Check "devolver otra vez la misma unidad -> 409 (solo quedaba 1)" ((Invoke-Api "POST" $url @{ factura_id = $facB; tipo = "DEVOLUCION_PARCIAL"; motivo = "otra unidad"; items = @(@{ detalle_id = [int64]$detB.id; cantidad = 2 }) } $ta2 $null).Status -eq 409)
      }

      # --- C: cambio de metodo (la venta esta en un turno ABIERTO: se corrigen las cifras) ---
      $sc = Invoke-Api "POST" $url @{ factura_id = $facC; tipo = "CAMBIO_METODO"; motivo = "Prueba: el cliente pago por transferencia, no en efectivo"; pagos = @(@{ metodo_pago = "TRANSFERENCIA"; valor = $precio }) } $ta2 $null
      Check "pedir el cambio de metodo de C -> 201" ($sc.Status -eq 201) ("estado " + $sc.Status + " " + $sc.Text)
      if ($sc.Status -eq 201) {
        $idSC = [int64]$sc.Data.solicitud.id
        Check "un cambio de metodo no devuelve dinero -> 400 si se intenta" ((Invoke-Api "POST" "$url/$idSC/aprobar" @{ valor_devolver = 500 } $token $null).Status -eq 400)
        $apC = Invoke-Api "POST" "$url/$idSC/aprobar" @{} $token $null
        Check "el ADMIN aprueba el cambio -> 200 y se aplico" (($apC.Status -eq 200) -and $apC.Data.solicitud.aplicada -and (-not $apC.Data.solicitud.por_devolver)) ("estado " + $apC.Status + " " + $apC.Text)
        $facCNueva = (Invoke-Api "GET" "$FacturacionUrl/facturas/$facC" $null $token $null).Data
        Check "los pagos de C ahora son de transferencia" ((@($facCNueva.pagos).Count -eq 1) -and (@($facCNueva.pagos)[0].metodo_pago -eq "TRANSFERENCIA"))
        $c3 = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
        Check "el efectivo esperado bajo y la transferencia subio" (([int64]$c3.Data.esperado_con_base -eq ($base + $precio)) -and ([int64]$c3.Data.resumen.por_metodo.TRANSFERENCIA.total -eq $precio)) ("esperado " + $c3.Data.esperado_con_base)
      }

      # --- D: rechazo, y otra solicitud que queda pendiente al cerrar ---
      $sd = Invoke-Api "POST" $url @{ factura_id = $facD; tipo = "ANULACION"; motivo = "Prueba: al cliente no le gusto" } $ta2 $null
      Check "pedir la anulacion de D -> 201" ($sd.Status -eq 201) ("estado " + $sd.Status + " " + $sd.Text)
      if ($sd.Status -eq 201) {
        $idSD = [int64]$sd.Data.solicitud.id
        Check "rechazar sin explicar la razon -> 400" ((Invoke-Api "POST" "$url/$idSD/rechazar" @{} $token $null).Status -eq 400)
        $rcD = Invoke-Api "POST" "$url/$idSD/rechazar" @{ nota = "Ya se habia consumido" } $token $null
        Check "el ADMIN rechaza -> 200, sin dinero que devolver" (($rcD.Status -eq 200) -and ($rcD.Data.solicitud.estado -eq "RECHAZADA") -and (-not $rcD.Data.solicitud.requiere_devolucion)) ("estado " + $rcD.Status + " " + $rcD.Text)
        Check "rechazar dos veces -> 409" ((Invoke-Api "POST" "$url/$idSD/rechazar" @{ nota = "otra vez" } $token $null).Status -eq 409)
        Check "una solicitud rechazada no se puede devolver -> 409" ((Invoke-Api "POST" "$url/$idSD/devolver" @{} $ta2 $null).Status -eq 409)
        Check "la factura D sigue EMITIDA" ((Invoke-Api "GET" "$FacturacionUrl/facturas/$facD" $null $token $null).Data.estado -eq "EMITIDA")
      }
      $sd2 = Invoke-Api "POST" $url @{ factura_id = $facD; tipo = "CAMBIO_METODO"; motivo = "Prueba: pago con tarjeta, no en efectivo"; pagos = @(@{ metodo_pago = "TARJETA"; valor = $precio }) } $ta2 $null
      Check "tras un rechazo se puede pedir otra cosa sobre la venta -> 201" ($sd2.Status -eq 201) ("estado " + $sd2.Status + " " + $sd2.Text)

      # --- cancelar con motivo: productos sueltos y pedido completo (pedidos SIN pagar) ---
      $oe = Nueva-Orden $ta2 $pid_ 3
      if ($oe.Status -eq 201) {
        $ordE = [int64]$oe.Data.orden_id
        $detE = @((Obtener-Orden $ta2 $ordE).Data.detalle)[0]
        $cpUrl = "$OrdenesUrl/ordenes/$ordE/cancelar-producto"
        Check "cancelar un producto sin motivo -> 400" ((Invoke-Api "POST" $cpUrl @{ detalle_id = [int64]$detE.id; cantidad = 1 } $ta2 $null).Status -eq 400)
        Check "cancelar con un motivo de 2 letras -> 400" ((Invoke-Api "POST" $cpUrl @{ detalle_id = [int64]$detE.id; cantidad = 1; motivo = "ab" } $ta2 $null).Status -eq 400)
        Check "cancelar un producto que no es de la orden -> 404" ((Invoke-Api "POST" $cpUrl @{ detalle_id = 999999999; cantidad = 1; motivo = "Prueba: producto ajeno" } $ta2 $null).Status -eq 404)
        Check "cancelar mas unidades de las pedidas -> 400" ((Invoke-Api "POST" $cpUrl @{ detalle_id = [int64]$detE.id; cantidad = 4; motivo = "Prueba: demasiadas unidades" } $ta2 $null).Status -eq 400)
        Check "esos rechazos no cambiaron la orden" ([int64](Obtener-Orden $ta2 $ordE).Data.subtotal -eq (3 * $precio))
        $ce = Invoke-Api "POST" $cpUrl @{ detalle_id = [int64]$detE.id; cantidad = 1; motivo = "Prueba: salio un pelo en el producto" } $ta2 $null
        Check "cancelar 1 de 3 unidades con motivo -> 200 y el total baja" (($ce.Status -eq 200) -and ([int64]$ce.Data.total -eq (2 * $precio)) -and ([int64]$ce.Data.cancelado -eq $precio)) ("estado " + $ce.Status + " " + $ce.Text)
        $oeDespues = (Obtener-Orden $ta2 $ordE).Data
        Check "la orden quedo con 2 unidades y el subtotal nuevo" ((@($oeDespues.detalle)[0].cantidad -eq 2) -and ([int64]$oeDespues.subtotal -eq (2 * $precio)) -and ([int64]$oeDespues.total -eq (2 * $precio)))
        Check "la orden guarda la cancelacion con su motivo" ((@($oeDespues.cancelaciones).Count -eq 1) -and (@($oeDespues.cancelaciones)[0].motivo -like "*pelo*"))
        Check "cajero: ver la lista de cancelaciones -> 403" ((Invoke-Api "GET" "$OrdenesUrl/cancelaciones" $null $ta2 $null).Status -eq 403)
        $lc = Invoke-Api "GET" "$OrdenesUrl/cancelaciones?orden_id=$ordE" $null $token $null
        $lc1 = @($lc.Data)[0]
        Check "el ADMIN ve la cancelacion con su motivo, el producto y quien la hizo" (($lc.Status -eq 200) -and (@($lc.Data).Count -eq 1) -and ($lc1.tipo -eq "PRODUCTO") -and ($lc1.motivo -like "*pelo*") -and ([int64]$lc1.valor -eq $precio) -and ($lc1.usuario_nombre -eq "Prueba")) ("estado " + $lc.Status + " " + $lc.Text)
        Check "filtro de cancelaciones con tipo inventado -> 400" ((Invoke-Api "GET" "$OrdenesUrl/cancelaciones?tipo=XX" $null $token $null).Status -eq 400)
        $cr = Invoke-Api "POST" $cpUrl @{ detalle_id = [int64]$detE.id; motivo = "Prueba: se cancela todo lo que quedaba" } $ta2 $null
        Check "cancelar lo que quedaba (sin cantidad) -> la orden queda CANCELADA y en 0" (($cr.Status -eq 200) -and $cr.Data.orden_cancelada -and ((Obtener-Orden $ta2 $ordE).Data.estado -eq "CANCELADA") -and ([int64](Obtener-Orden $ta2 $ordE).Data.subtotal -eq 0)) ("estado " + $cr.Status + " " + $cr.Text)
        Check "una orden cancelada no admite mas cancelaciones -> 409" ((Invoke-Api "POST" $cpUrl @{ detalle_id = [int64]$detE.id; motivo = "Prueba: otra vez" } $ta2 $null).Status -eq 409)
      }
      Check "cancelar un producto de una orden PAGADA -> 409 (se pide la devolucion)" ((Invoke-Api "POST" "$OrdenesUrl/ordenes/$([int64]$ob.Data.orden_id)/cancelar-producto" @{ detalle_id = [int64]$detB.id; cantidad = 1; motivo = "Prueba: ya estaba pagada" } $ta2 $null).Status -eq 409)
      $of = Nueva-Orden $ta2 $pid_ 1
      if ($of.Status -eq 201) {
        $ordF = [int64]$of.Data.orden_id
        $urlEstadoF = "$OrdenesUrl/ordenes/$ordF/estado"
        Check "cancelar un pedido sin motivo -> 400" ((Invoke-Api "PATCH" $urlEstadoF @{ estado = "CANCELADA" } $ta2 $null).Status -eq 400)
        Check "...y el pedido sigue abierto" ((Obtener-Orden $ta2 $ordF).Data.estado -ne "CANCELADA")
        $cf = Invoke-Api "PATCH" $urlEstadoF @{ estado = "CANCELADA"; motivo = "Prueba: el cliente se arrepintio" } $ta2 $null
        Check "cancelar el pedido con motivo -> 200" ($cf.Status -eq 200) ("estado " + $cf.Status + " " + $cf.Text)
        $lf = @((Invoke-Api "GET" "$OrdenesUrl/cancelaciones?orden_id=$ordF" $null $token $null).Data)
        Check "el ADMIN ve la cancelacion del pedido con su motivo y su valor" ((@($lf).Count -eq 1) -and ($lf[0].tipo -eq "ORDEN") -and ($lf[0].motivo -like "*arrepintio*") -and ([int64]$lf[0].valor -eq $precio))
      }

      # --- permisos entre cajeros ---
      Check "el ADMIN ve todas las solicitudes de la prueba" (@((Invoke-Api "GET" "${url}?turno_id=$turnoAn" $null $token $null).Data).Count -eq 5)
      $cT = Invoke-Api "GET" "$FacturacionUrl/reportes/turno/$turnoAn" $null $ta2 $null
      Check "el resumen del turno cuenta 1 solicitud pendiente" ([int64]$cT.Data.solicitudes_pendientes -eq 1) ("pendientes " + $cT.Data.solicitudes_pendientes)

      # --- cierre: el esperado descuenta lo devuelto y la foto guarda las devoluciones ---
      $cuadreFinal = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
      $esperadoFinal = [int64]$cuadreFinal.Data.esperado_con_base
      Check "antes de cerrar: esperado = base + 1 venta en efectivo (A se devolvio, C cambio de metodo)" ($esperadoFinal -eq ($base + $precio)) ("esperado " + $esperadoFinal)
      Resolver-Abiertos $token
      # hubo una transferencia (la venta C que cambio de metodo) y ningun comprobante: hay que dejar escrito por que
      $sinNota = Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{}; incluye_base = $true; deja_en_caja = 0; datafono_total = $precio } $ta2 $null
      Check "hubo transferencias y ningun comprobante: cerrar sin la razon -> 400 NOTA_COMPROBANTES_REQUERIDA" (($sinNota.Status -eq 400) -and ($sinNota.Data.codigo -eq "NOTA_COMPROBANTES_REQUERIDA")) ("estado " + $sinNota.Status + " " + $sinNota.Text)
      Check "una razon de 2 letras tampoco -> 400" ((Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{}; incluye_base = $true; deja_en_caja = 0; datafono_total = $precio; comprobantes_nota = "ab" } $ta2 $null).Status -eq 400)
      Check "ninguno de esos intentos cerro el turno" ($null -ne (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $ta2 $null).Data.turno)
      $cierreA = Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{}; incluye_base = $true; deja_en_caja = 0; datafono_total = $precio; notas = "cierre de prueba de anulaciones"; comprobantes_nota = "Prueba automatica: no se anotaron comprobantes" } $ta2 $null
      Check "cerrar el turno con una solicitud pendiente -> 200" ($cierreA.Status -eq 200) ("estado " + $cierreA.Status + " " + $cierreA.Text)
      if ($cierreA.Status -eq 200) {
        $tc = $cierreA.Data.turno
        Check "la foto del cierre guarda el efectivo esperado ya descontado" ([int64]$tc.efectivo_esperado -eq $esperadoFinal)
        Check "la foto guarda lo devuelto: efectivo y tarjeta" (([int64]$tc.devoluciones_efectivo -eq $precio) -and ([int64]$tc.devoluciones_tarjeta -eq $precio) -and ([int64]$tc.devoluciones_transferencia -eq 0)) ("ef " + $tc.devoluciones_efectivo + " ta " + $tc.devoluciones_tarjeta)
        Check "la foto guarda las solicitudes que quedaron pendientes (1)" ([int64]$tc.solicitudes_pendientes -eq 1)
        Check "la foto guarda la razon de que no hubiera comprobantes" ($tc.comprobantes_nota -eq "Prueba automatica: no se anotaron comprobantes") ("nota " + $tc.comprobantes_nota)
        Check "las ventas del turno cerrado siguen brutas (3 en efectivo se vendieron al cobrar; una paso a transferencia)" ([int64]$tc.total_ventas -eq (5 * $precio))

        # --- cancelaciones de un turno: cada cajero ve solo las suyas; el ADMIN, las de cualquiera ---
        $cancT = Invoke-Api "GET" "$TurnosUrl/turnos/$turnoAn/cancelaciones" $null $ta2 $null
        Check "el cajero ve las cancelaciones de su turno (al menos las 3 de la prueba) con su motivo" (($cancT.Status -eq 200) -and ([int]$cancT.Data.cantidad -ge 3) -and ([int64]$cancT.Data.total -gt 0) -and (@($cancT.Data.lista | Where-Object { $_.motivo -like "*pelo*" }).Count -ge 1)) ("estado " + $cancT.Status + " " + $cancT.Text)
        Check "el ADMIN ve las cancelaciones de ese turno" ((Invoke-Api "GET" "$TurnosUrl/turnos/$turnoAn/cancelaciones" $null $token $null).Status -eq 200)
        Check "cancelaciones de un turno que no existe -> 404" ((Invoke-Api "GET" "$TurnosUrl/turnos/999999999/cancelaciones" $null $ta2 $null).Status -eq 404)
        $porEnt = Invoke-Api "GET" "$FacturacionUrl/solicitudes/por-entregar" $null $ta2 $null
        Check "el cajero ve las devoluciones por entregar (de cualquier turno) y el total cuadra con la lista" (($porEnt.Status -eq 200) -and ([int]$porEnt.Data.cantidad -eq @($porEnt.Data.lista).Count) -and ([int64]$porEnt.Data.total -eq [int64](@($porEnt.Data.lista | ForEach-Object { [int64]$_.valor_devolver }) | Measure-Object -Sum).Sum)) ("estado " + $porEnt.Status + " " + $porEnt.Text)

        # --- turno cerrado: el cambio de metodo se aprueba pero NO toca las cifras ---
        $abA2 = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 0; nota = "prueba de anulaciones, segundo turno" } $ta2 $null
        Check "el cajero abre otro turno -> 201" ($abA2.Status -eq 201) ("estado " + $abA2.Status + " " + $abA2.Text)
        if ($abA2.Status -eq 201) {
          $turnoAn2 = [int64]$abA2.Data.turno.id
          $script:turnosCreados += $turnoAn2
          $apD2 = Invoke-Api "POST" "$url/$([int64]$sd2.Data.solicitud.id)/aprobar" @{} $token $null
          Check "venta de un turno CERRADO: el admin aprueba el cambio -> 200" ($apD2.Status -eq 200) ("estado " + $apD2.Status + " " + $apD2.Text)
          Check "...pero queda solo como nota: no se aplico" (-not $apD2.Data.solicitud.aplicada)
          $facDDespues = (Invoke-Api "GET" "$FacturacionUrl/facturas/$facD" $null $token $null).Data
          Check "los pagos de D siguen igual (efectivo): el turno cerrado no se toca" (@($facDDespues.pagos)[0].metodo_pago -eq "EFECTIVO")
          $tCerrado = (Invoke-Api "GET" "$TurnosUrl/turnos/$turnoAn" $null $token $null).Data
          Check "la foto del turno cerrado no cambio" (([int64]$tCerrado.efectivo_esperado -eq $esperadoFinal) -and ([int64]$tCerrado.solicitudes_pendientes -eq 1))

          # --- gastos del turno: se anotan durante el turno y descuentan el efectivo esperado ---
          $gUrl = "$TurnosUrl/turnos/actual/gastos"
          Check "gasto sin motivo -> 400" ((Invoke-Api "POST" $gUrl @{ valor = 3000 } $ta2 $null).Status -eq 400)
          Check "gasto con motivo de 2 letras -> 400" ((Invoke-Api "POST" $gUrl @{ motivo = "ab"; valor = 3000 } $ta2 $null).Status -eq 400)
          Check "gasto de valor 0 -> 400" ((Invoke-Api "POST" $gUrl @{ motivo = "Prueba: hielo"; valor = 0 } $ta2 $null).Status -eq 400)
          Check "gasto con decimales -> 400" ((Invoke-Api "POST" $gUrl @{ motivo = "Prueba: hielo"; valor = 10.5 } $ta2 $null).Status -eq 400)
          Check "gasto con un metodo inventado -> 400" ((Invoke-Api "POST" $gUrl @{ motivo = "Prueba: hielo"; valor = 3000; metodo_pago = "CHEQUE" } $ta2 $null).Status -eq 400)
          $g1 = Invoke-Api "POST" $gUrl @{ motivo = "Prueba: hielo para la barra"; valor = 3000 } $ta2 $null
          Check "gasto en efectivo (por defecto) -> 201" (($g1.Status -eq 201) -and ($g1.Data.cantidad -eq 1) -and ([int64]$g1.Data.por_metodo.EFECTIVO.total -eq 3000)) ("estado " + $g1.Status + " " + $g1.Text)
          $g2 = Invoke-Api "POST" $gUrl @{ motivo = "Prueba: pago al domiciliario"; valor = 5000; metodo_pago = "TRANSFERENCIA" } $ta2 $null
          Check "gasto por transferencia -> 201 y queda aparte del efectivo" (($g2.Status -eq 201) -and ($g2.Data.cantidad -eq 2) -and ([int64]$g2.Data.total -eq 8000) -and ([int64]$g2.Data.por_metodo.TRANSFERENCIA.total -eq 5000) -and ([int64]$g2.Data.por_metodo.EFECTIVO.total -eq 3000)) ("estado " + $g2.Status + " " + $g2.Text)
          $g3 = Invoke-Api "POST" $gUrl @{ motivo = "Prueba: gasto que se borra"; valor = 1000 } $ta2 $null
          Check "borrar un gasto -> 200 y baja la cuenta" (($g3.Status -eq 201) -and ((Invoke-Api "DELETE" "$gUrl/$([int64](@($g3.Data.lista)[-1].id))" $null $ta2 $null).Data.cantidad -eq 2))
          Check "borrar un gasto que no existe -> 404" ((Invoke-Api "DELETE" "$gUrl/999999999" $null $ta2 $null).Status -eq 404)
          Check "el ADMIN ve los gastos de ese turno" ((Invoke-Api "GET" "$TurnosUrl/turnos/$turnoAn2/gastos" $null $token $null).Data.cantidad -eq 2)
          $cg = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
          Check "el efectivo esperado descuenta solo el gasto en efectivo (base 0 - 3000)" (([int64]$cg.Data.esperado_con_base -eq -3000) -and ([int64]$cg.Data.gastos.cantidad -eq 2)) ("esperado " + $cg.Data.esperado_con_base)
          Check "el cuadre trae las devoluciones por entregar" ($null -ne $cg.Data.por_entregar)

          # --- retiros e ingresos de efectivo: mueven el efectivo esperado, no son gasto ni venta ---
          $eUrl = "$TurnosUrl/turnos/actual/efectivo"
          Check "movimiento sin tipo -> 400" ((Invoke-Api "POST" $eUrl @{ motivo = "Prueba: retiro"; valor = 4000 } $ta2 $null).Status -eq 400)
          Check "movimiento con un tipo inventado -> 400" ((Invoke-Api "POST" $eUrl @{ tipo = "PRESTAMO"; motivo = "Prueba: retiro"; valor = 4000 } $ta2 $null).Status -eq 400)
          Check "movimiento sin motivo -> 400" ((Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; valor = 4000 } $ta2 $null).Status -eq 400)
          Check "movimiento con motivo de 2 letras -> 400" ((Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; motivo = "ab"; valor = 4000 } $ta2 $null).Status -eq 400)
          Check "movimiento de valor 0 -> 400" ((Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; motivo = "Prueba: retiro"; valor = 0 } $ta2 $null).Status -eq 400)
          Check "movimiento con decimales -> 400" ((Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; motivo = "Prueba: retiro"; valor = 10.5 } $ta2 $null).Status -eq 400)
          Check "sin token no se ven los movimientos -> 401" ((Invoke-Api "GET" $eUrl $null $null $null).Status -eq 401)
          $m1 = Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; motivo = "Prueba: retiro del jefe"; valor = 4000 } $ta2 $null
          Check "retiro de efectivo -> 201" (($m1.Status -eq 201) -and ($m1.Data.cantidad -eq 1) -and ([int64]$m1.Data.retiros.total -eq 4000)) ("estado " + $m1.Status + " " + $m1.Text)
          $m2 = Invoke-Api "POST" $eUrl @{ tipo = "INGRESO"; motivo = "Prueba: aporte para cambio"; valor = 6000 } $ta2 $null
          Check "ingreso de efectivo -> 201 y el neto suma" (($m2.Status -eq 201) -and ($m2.Data.cantidad -eq 2) -and ([int64]$m2.Data.ingresos.total -eq 6000) -and ([int64]$m2.Data.neto -eq 2000)) ("estado " + $m2.Status + " " + $m2.Text)
          $m3 = Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; motivo = "Prueba: se borra"; valor = 1000 } $ta2 $null
          Check "quitar un movimiento -> 200 y baja la cuenta" (($m3.Status -eq 201) -and ((Invoke-Api "DELETE" "$eUrl/$([int64](@($m3.Data.lista)[-1].id))" $null $ta2 $null).Data.cantidad -eq 2))
          Check "quitar un movimiento que no existe -> 404" ((Invoke-Api "DELETE" "$eUrl/999999999" $null $ta2 $null).Status -eq 404)
          Check "el ADMIN ve los movimientos de ese turno con su motivo" ((@((Invoke-Api "GET" "$TurnosUrl/turnos/$turnoAn2/efectivo" $null $token $null).Data.lista | Where-Object { $_.motivo -eq "Prueba: retiro del jefe" }).Count -eq 1))
          $ce = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null
          Check "el efectivo esperado resta los retiros y suma los ingresos (-3000 gasto - 4000 + 6000)" (([int64]$ce.Data.esperado_con_base -eq -1000) -and ([int64]$ce.Data.movimientos_efectivo.cantidad -eq 2)) ("esperado " + $ce.Data.esperado_con_base)
          Check "los retiros no cuentan como gasto (siguen 2 gastos)" ([int64]$ce.Data.gastos.cantidad -eq 2)

          # --- cierre guardado: el avance queda en el servidor, ligado al turno ---
          $bUrl = "$TurnosUrl/turnos/actual/borrador"
          Check "guardar un borrador que no es un objeto -> 400" ((Invoke-Api "PUT" $bUrl @{ datos = "texto" } $ta2 $null).Status -eq 400)
          $bp = Invoke-Api "PUT" $bUrl @{ datos = @{ notas = "avance de prueba"; conteo = @{ "50000" = 1 } } } $ta2 $null
          Check "guardar el avance del cierre -> 200" (($bp.Status -eq 200) -and ($bp.Data.borrador.datos.notas -eq "avance de prueba")) ("estado " + $bp.Status + " " + $bp.Text)
          Check "el cuadre devuelve el avance guardado" ((Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $ta2 $null).Data.borrador.datos.notas -eq "avance de prueba")
          Check "el turno marca que tiene un cierre empezado" ($null -ne (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $ta2 $null).Data.turno.borrador_guardado_en)
          Check "descartar el avance -> 200 y desaparece" (((Invoke-Api "DELETE" $bUrl $null $ta2 $null).Status -eq 200) -and ($null -eq (Invoke-Api "GET" $bUrl $null $ta2 $null).Data.borrador))
          $null = Invoke-Api "PUT" $bUrl @{ datos = @{ notas = "se borra al cerrar" } } $ta2 $null

          $cierreAn2 = Invoke-Api "POST" "$TurnosUrl/turnos/$turnoAn2/cerrar" @{ conteo = @{}; incluye_base = $false; deja_en_caja = 0; datafono_total = 0 } $token $null
          Check "el ADMIN cierra el turno con gastos -> 200" ($cierreAn2.Status -eq 200) ("estado " + $cierreAn2.Status + " " + $cierreAn2.Text)
          if ($cierreAn2.Status -eq 200) {
            $t2c = $cierreAn2.Data.turno
            Check "la foto del cierre guarda los gastos por metodo" (([int64]$t2c.gastos_efectivo -eq 3000) -and ([int64]$t2c.gastos_transferencia -eq 5000) -and ([int64]$t2c.gastos_tarjeta -eq 0) -and ([int64]$t2c.gastos_cantidad -eq 2)) ("ef " + $t2c.gastos_efectivo + " tr " + $t2c.gastos_transferencia)
            Check "el esperado guardado ya descontaba el gasto en efectivo y los movimientos" (([int64]$t2c.efectivo_esperado -eq -1000) -and ([int64]$t2c.diferencia -eq 1000)) ("esperado " + $t2c.efectivo_esperado)
            Check "la foto del cierre guarda los retiros e ingresos" (([int64]$t2c.retiros_efectivo -eq 4000) -and ([int64]$t2c.ingresos_efectivo -eq 6000) -and ([int64]$t2c.movimientos_efectivo_cantidad -eq 2)) ("ret " + $t2c.retiros_efectivo + " ing " + $t2c.ingresos_efectivo)
            Check "el turno cerrado ya no admite movimientos nuevos (no hay turno abierto) -> 404" ((Invoke-Api "POST" $eUrl @{ tipo = "RETIRO"; motivo = "Prueba: tarde"; valor = 1000 } $ta2 $null).Status -eq 404)
            Check "el movimiento sigue consultable en el turno cerrado" ((Invoke-Api "GET" "$TurnosUrl/turnos/$turnoAn2/efectivo" $null $token $null).Data.cantidad -eq 2)
            Check "la foto guarda las devoluciones apartadas (por entregar al cerrar)" ($null -ne $t2c.devoluciones_apartadas)
            Check "al cerrar se borra el avance guardado" ($null -eq $t2c.borrador_guardado_en)
          }
        }
      }
    }
  }
}
if ($anId -gt 0) {
  Check "eliminar el cajero de prueba de anulaciones -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$anId" $null $token $null).Status -eq 200)
}

Titulo "13b. Cambio de producto en una venta ya pagada"
$correoCp = "cajero.prueba.cambios@perrones.local"
$passCp = "Cajero123!"
$cpId = 0
$ucp = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Cambios"; correo = $correoCp; telefono = "3000000004"; password = $passCp; rol = "CAJERO" } $token $null
if ($ucp.Status -eq 201) {
  $cpId = [int]$ucp.Data.insertId
} else {
  $previoCp = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoCp } | Select-Object -First 1
  if ($previoCp) { $cpId = [int]$previoCp.id }
}
Check "crear cajero de prueba para cambios -> 201" ($ucp.Status -eq 201) ("estado " + $ucp.Status + " " + $ucp.Text)
$lcp = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoCp; password = $passCp } $null $null
Check "el cajero de cambios inicia sesion" (($lcp.Status -eq 200) -and $lcp.Data.token) ("estado " + $lcp.Status + " " + $lcp.Text)

# Cuatro productos de prueba con precios distintos (se borran al final)
$prodCp = @{}
foreach ($def in @(@{ k = "barato"; n = "ZZ cambio barato"; p = 1000 }, @{ k = "medio"; n = "ZZ cambio medio"; p = 2000 }, @{ k = "caro"; n = "ZZ cambio caro"; p = 5000 }, @{ k = "agotado"; n = "ZZ cambio agotado"; p = 3000 })) {
  $rp = Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = $def.n; precio = $def.p; categoria = "Extras"; descripcion = "se borra al final"; imagen = "" } $token $null
  if ($rp.Status -eq 201) { $prodCp[$def.k] = [int]$rp.Data.producto.id }
}
Check "crear los 4 productos de prueba del cambio" ($prodCp.Count -eq 4) ("se crearon " + $prodCp.Count)
if ($prodCp.ContainsKey("agotado")) {
  Check "marcar uno agotado -> 200" ((Invoke-Api "PATCH" "$ProductosUrl/productos/$($prodCp['agotado'])" @{ disponible = $false } $token $null).Status -eq 200)
}

if (($lcp.Status -eq 200) -and $lcp.Data.token -and ($prodCp.Count -eq 4)) {
  $tcp = $lcp.Data.token
  $baseCp = 10000
  $abCp = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = $baseCp; nota = "prueba de cambios (verificar_flujo)" } $tcp $null
  Check "el cajero abre su turno -> 201" ($abCp.Status -eq 201) ("estado " + $abCp.Status + " " + $abCp.Text)
  if ($abCp.Status -eq 201) {
    $turnoCp = [int64]$abCp.Data.turno.id
    $script:turnosCreados += $turnoCp

    # Venta: 2 unidades del producto medio (4.000) en efectivo, ya entregada
    $oCp = Nueva-Orden $tcp $prodCp["medio"] 2
    $fCp = Facturar $tcp ([int64]$oCp.Data.orden_id) @(@{ metodo_pago = "EFECTIVO"; valor = 4000 }) 0 $null
    Check "se cobro la venta de prueba (2 x 2.000)" (($oCp.Status -eq 201) -and ($fCp.Status -eq 201)) ("estados " + $oCp.Status + "," + $fCp.Status)
    if (($oCp.Status -eq 201) -and ($fCp.Status -eq 201)) {
      $ordCp = [int64]$oCp.Data.orden_id
      $facCp = [int64]$fCp.Data.factura_id
      $null = Cambiar-Estado $tcp $ordCp "ENTREGADA"
      Check "la orden quedo ENTREGADA y PAGADA" ((Obtener-Orden $tcp $ordCp).Data.estado -eq "ENTREGADA")
      $detCp = @((Obtener-Orden $tcp $ordCp).Data.detalle)[0]
      $urlCp = "$FacturacionUrl/facturas/$facCp/cambio-producto"
      $motivoCp = "Prueba: el cliente cambio de idea"

      # --- validaciones: no deben dejar rastro ---
      Check "sin token no se cambia -> 401" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["caro"]; motivo = $motivoCp } $null $null).Status -eq 401)
      Check "cambio sin motivo -> 400" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["caro"]; motivo = "" } $tcp $null).Status -eq 400)
      Check "cambio con un metodo inventado -> 400" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["caro"]; motivo = $motivoCp; metodo_pago = "CHEQUE" } $tcp $null).Status -eq 400)
      Check "cambio por un producto que no existe -> 404" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = 999999999; motivo = $motivoCp } $tcp $null).Status -eq 404)
      Check "cambio por el mismo producto -> 400" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["medio"]; motivo = $motivoCp } $tcp $null).Status -eq 400)
      Check "cambiar mas unidades de las que hay -> 400" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["caro"]; cantidad = 3; motivo = $motivoCp } $tcp $null).Status -eq 400)
      Check "cambiar por un producto agotado -> 409" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["agotado"]; motivo = $motivoCp } $tcp $null).Status -eq 409)
      Check "cambiar una linea que no es de la venta -> 404" ((Invoke-Api "POST" $urlCp @{ detalle_id = 999999999; producto_id = $prodCp["caro"]; motivo = $motivoCp } $tcp $null).Status -eq 404)
      Check "cambiar en una factura que no existe -> 404" ((Invoke-Api "POST" "$FacturacionUrl/facturas/999999999/cambio-producto" @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["caro"]; motivo = $motivoCp } $tcp $null).Status -eq 404)
      $ordCp0 = (Obtener-Orden $tcp $ordCp).Data
      Check "esos rechazos no tocaron el pedido ni dejaron cambios" (($ordCp0.estado -eq "ENTREGADA") -and (@($ordCp0.detalle).Count -eq 1) -and (@($ordCp0.cambios).Count -eq 0) -and ([int64]$ordCp0.subtotal -eq 4000) -and ([int](Invoke-Api "GET" "$FacturacionUrl/cambios?factura_id=$facCp" $null $tcp $null).Data.cantidad -eq 0))

      # --- el nuevo producto cuesta MAS: se cobra la diferencia con tarjeta ---
      $refCp = "pc-" + [guid]::NewGuid().ToString("N")
      $cuerpoExc = @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["caro"]; cantidad = 1; motivo = $motivoCp; metodo_pago = "TARJETA"; referencia = $refCp }
      $cx = Invoke-Api "POST" $urlCp $cuerpoExc $tcp $null
      Check "cambiar 1 unidad de 2.000 por una de 5.000 -> 201 y se cobran 3.000 con tarjeta" (($cx.Status -eq 201) -and ([int64]$cx.Data.cambio.valor_excedente -eq 3000) -and ([int64]$cx.Data.cambio.valor_devuelto -eq 0) -and ($cx.Data.cambio.metodo_pago -eq "TARJETA") -and ([int64]$cx.Data.cambio.turno_id -eq $turnoCp)) ("estado " + $cx.Status + " " + $cx.Text)
      Check "el cambio no necesito aprobacion (no creo ninguna solicitud)" (@((Invoke-Api "GET" "$FacturacionUrl/solicitudes?factura_id=$facCp" $null $token $null).Data).Count -eq 0)
      $rep = Invoke-Api "POST" $urlCp $cuerpoExc $tcp $null
      Check "repetir la misma referencia -> 200 'repetido' y no cambia nada otra vez" (($rep.Status -eq 200) -and $rep.Data.repetido -and ([int](Invoke-Api "GET" "$FacturacionUrl/cambios?factura_id=$facCp" $null $tcp $null).Data.cantidad -eq 1)) ("estado " + $rep.Status + " " + $rep.Text)
      $ordCp1 = (Obtener-Orden $tcp $ordCp).Data
      Check "el pedido volvio a preparacion (PENDIENTE) y sigue PAGADO" (($ordCp1.estado -eq "PENDIENTE") -and ($ordCp1.estado_pago -eq "PAGADA")) ("estado " + $ordCp1.estado + " / " + $ordCp1.estado_pago)
      Check "el pedido quedo con 1 unidad del producto medio y 1 del caro (7.000)" ((@($ordCp1.detalle).Count -eq 2) -and ([int64]$ordCp1.subtotal -eq 7000) -and (@($ordCp1.detalle | Where-Object { [int]$_.producto_id -eq $prodCp["caro"] }).Count -eq 1)) ("subtotal " + $ordCp1.subtotal)
      Check "el pedido guardo el registro del cambio" (@($ordCp1.cambios).Count -eq 1)
      $facDesp = (Invoke-Api "GET" "$FacturacionUrl/facturas/$facCp" $null $token $null).Data
      Check "la factura original no cambio (4.000, efectivo)" (([int64]$facDesp.total -eq 4000) -and ($facDesp.estado -eq "EMITIDA") -and (@($facDesp.pagos).Count -eq 1))
      $cuCp = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $tcp $null
      Check "el excedente suma a las ventas del turno (tarjeta 3.000, total 7.000)" (([int64]$cuCp.Data.resumen.por_metodo.TARJETA.total -eq 3000) -and ([int64]$cuCp.Data.resumen.total -eq 7000)) ("tarjeta " + $cuCp.Data.resumen.por_metodo.TARJETA.total + " total " + $cuCp.Data.resumen.total)
      Check "cobrar con tarjeta no cambia el efectivo esperado (base + 4.000)" ([int64]$cuCp.Data.esperado_con_base -eq ($baseCp + 4000)) ("esperado " + $cuCp.Data.esperado_con_base)

      # --- el nuevo producto cuesta MENOS: se entrega la diferencia en efectivo ---
      $detCaro = @($ordCp1.detalle | Where-Object { [int]$_.producto_id -eq $prodCp["caro"] })[0]
      $cd = Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCaro.id; producto_id = $prodCp["barato"]; motivo = "Prueba: prefirio algo mas barato" } $tcp $null
      Check "cambiar el de 5.000 por uno de 1.000 -> 201 y se entregan 4.000 en efectivo (por defecto)" (($cd.Status -eq 201) -and ([int64]$cd.Data.cambio.valor_devuelto -eq 4000) -and ([int64]$cd.Data.cambio.valor_excedente -eq 0) -and ($cd.Data.cambio.metodo_pago -eq "EFECTIVO")) ("estado " + $cd.Status + " " + $cd.Text)
      $cuCp2 = Invoke-Api "GET" "$TurnosUrl/turnos/actual/cuadre" $null $tcp $null
      Check "la diferencia entregada baja el efectivo esperado (base + 4.000 - 4.000)" ([int64]$cuCp2.Data.esperado_con_base -eq $baseCp) ("esperado " + $cuCp2.Data.esperado_con_base)
      Check "y aparece entre las devoluciones del turno (4.000 en efectivo)" (([int64]$cuCp2.Data.resumen.devoluciones.por_metodo.EFECTIVO.total -eq 4000) -and (@($cuCp2.Data.resumen.devoluciones.lista | Where-Object { $_.tipo -eq "CAMBIO_PRODUCTO" }).Count -eq 1))
      Check "el cuadre trae el bloque de cambios (2 cambios, 3.000 cobrados, 4.000 entregados)" (([int]$cuCp2.Data.resumen.cambios.cantidad -eq 2) -and ([int64]$cuCp2.Data.resumen.cambios.excedente -eq 3000) -and ([int64]$cuCp2.Data.resumen.cambios.devuelto -eq 4000))
      Check "las ventas brutas del turno siguen siendo 7.000 (4.000 vendidos + 3.000 de excedente)" ([int64]$cuCp2.Data.resumen.total -eq 7000)

      # --- lo que se puede anular cambia con los cambios (4.000 - 1.000 netos = 3.000) ---
      $anCp = Invoke-Api "POST" "$FacturacionUrl/solicitudes" @{ factura_id = $facCp; tipo = "ANULACION"; motivo = "Prueba: se anula la venta con cambios" } $tcp $null
      Check "anular una venta con cambios: lo maximo a devolver es el total mas lo que sumaron y restaron los cambios (3.000)" (($anCp.Status -eq 201) -and ([int64]$anCp.Data.solicitud.valor_maximo -eq 3000)) ("estado " + $anCp.Status + " " + $anCp.Text)
      Check "con una solicitud pendiente no se puede cambiar otro producto -> 409" ((Invoke-Api "POST" $urlCp @{ detalle_id = [int64]$detCp.id; producto_id = $prodCp["barato"]; motivo = $motivoCp } $tcp $null).Status -eq 409)
      if ($anCp.Status -eq 201) {
        Check "el ADMIN rechaza la anulacion de prueba -> 200" ((Invoke-Api "POST" "$FacturacionUrl/solicitudes/$([int64]$anCp.Data.solicitud.id)/rechazar" @{ nota = "Prueba: no se anula" } $token $null).Status -eq 200)
      }

      # --- listados ---
      $lstAdm = Invoke-Api "GET" "$FacturacionUrl/cambios?turno_id=$turnoCp" $null $token $null
      Check "el ADMIN ve los cambios del turno (2) con sus totales" (($lstAdm.Status -eq 200) -and ([int]$lstAdm.Data.cantidad -eq 2) -and ([int64]$lstAdm.Data.excedente -eq 3000) -and ([int64]$lstAdm.Data.devuelto -eq 4000)) ("estado " + $lstAdm.Status + " " + $lstAdm.Text)
      Check "cada cambio trae quien lo hizo, el motivo y los dos productos" ((@($lstAdm.Data.lista | Where-Object { ($_.usuario_nombre) -and ($_.motivo) -and ($_.detalle.anterior.nombre) -and ($_.detalle.nuevo.nombre) }).Count -eq 2))
      Check "el cajero ve los suyos" ([int](Invoke-Api "GET" "$FacturacionUrl/cambios?turno_id=$turnoCp" $null $tcp $null).Data.cantidad -eq 2)
      Check "listar cambios con fechas mal escritas -> 400" ((Invoke-Api "GET" "$FacturacionUrl/cambios?desde=2026-13-45" $null $token $null).Status -eq 400)

      # --- el pedido reabierto cuenta como pedido abierto: hay que entregarlo antes de cerrar ---
      $cierreCp = @{ conteo = @{}; incluye_base = $false; deja_en_caja = 0; datafono_total = 3000 }
      $cbCp = Invoke-Api "POST" "$TurnosUrl/turnos/$turnoCp/cerrar" $cierreCp $token $null
      Check "con el pedido cambiado todavia en preparacion no se cierra el turno -> 409 PEDIDOS_ABIERTOS" (($cbCp.Status -eq 409) -and ($cbCp.Data.codigo -eq "PEDIDOS_ABIERTOS")) ("estado " + $cbCp.Status + " " + $cbCp.Text)
      Check "el cajero entrega el pedido cambiado -> 200" ((Cambiar-Estado $tcp $ordCp "ENTREGADA").Status -eq 200)
      $ccCp = Invoke-Api "POST" "$TurnosUrl/turnos/$turnoCp/cerrar" $cierreCp $token $null
      Check "ya entregado, el ADMIN cierra el turno -> 200" ($ccCp.Status -eq 200) ("estado " + $ccCp.Status + " " + $ccCp.Text)
      if ($ccCp.Status -eq 200) {
        $tCp = $ccCp.Data.turno
        Check "la foto del cierre incluye el excedente en las ventas (total 7.000, tarjeta 3.000, efectivo 4.000)" (([int64]$tCp.total_ventas -eq 7000) -and ([int64]$tCp.ventas_tarjeta -eq 3000) -and ([int64]$tCp.ventas_efectivo -eq 4000)) ("total " + $tCp.total_ventas + " tarjeta " + $tCp.ventas_tarjeta + " efectivo " + $tCp.ventas_efectivo)
        Check "...y la diferencia entregada en las devoluciones (4.000 en efectivo)" ([int64]$tCp.devoluciones_efectivo -eq 4000)
        Check "el efectivo esperado del cierre ya trae el cambio (4.000 - 4.000 = 0)" ([int64]$tCp.efectivo_esperado -eq 0) ("esperado " + $tCp.efectivo_esperado)
      }
    }
  }
}
foreach ($k in @($prodCp.Keys)) {
  Check ("eliminar el producto de prueba " + $k + " -> 200") ((Invoke-Api "DELETE" "$ProductosUrl/productos/$($prodCp[$k])" $null $token $null).Status -eq 200)
}
if ($cpId -gt 0) {
  Check "eliminar el cajero de prueba de cambios -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$cpId" $null $token $null).Status -eq 200)
}

Titulo "14b. Inventario: insumos, recetas, produccion y descuento al enviar el pedido"
$invBase = Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $token $null
if ($invBase.Status -eq 0) {
  Write-Host "  (el servicio de inventario no responde en ${InventarioUrl}: se omite esta parte. Aplica la migracion 014 y levanta el servicio)" -ForegroundColor Yellow
} else {
  $script:inventarioProbado = $true
  Check "listar los insumos (ADMIN) -> 200" ($invBase.Status -eq 200) ("estado " + $invBase.Status + " " + $invBase.Text)
  Check "sin token no se entra al inventario -> 401" ((Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $null $null).Status -eq 401)
  Check "descontar directo sin la clave interna -> 403" ((Invoke-Api "POST" "$InventarioUrl/inventario/consumos" @{ referencia = "PRUEBA-1"; tipo = "VENTA"; lineas = @(@{ producto_id = 1; cantidad = 1 }) } $token $null).Status -eq 403)
  $av = Invoke-Api "GET" "$InventarioUrl/inventario/avisos" $null $token $null
  Check "avisos de inventario -> 200 con agotados y bajos" (($av.Status -eq 200) -and ($null -ne $av.Data.agotados) -and ($null -ne $av.Data.bajos)) ("estado " + $av.Status + " " + $av.Text)

  # Insumos de prueba: su nombre empieza por "ZZ Prueba" (el SQL de limpieza los borra por ese nombre)
  $suf = [guid]::NewGuid().ToString().Substring(0, 6)
  $nCarne = "ZZ Prueba carne $suf"
  $nBolsa = "ZZ Prueba bolsa $suf"
  $ic = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = $nCarne; unidad = "kg"; tipo = "COMPRADO"; minimo = 1 } $token $null
  $ib = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = $nBolsa; unidad = "bolsa"; tipo = "PRODUCIDO"; minimo = 5 } $token $null
  Check "crear dos insumos de prueba -> 201" (($ic.Status -eq 201) -and ($ib.Status -eq 201)) ("estados " + $ic.Status + "/" + $ib.Status + " " + $ic.Text + " " + $ib.Text)
  Check "un nombre repetido -> 409" ((Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = $nCarne; unidad = "kg" } $token $null).Status -eq 409)
  Check "un insumo sin nombre -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = ""; unidad = "kg" } $token $null).Status -eq 400)
  if (($ic.Status -eq 201) -and ($ib.Status -eq 201)) {
    $idC = [int]$ic.Data.id
    $idB = [int]$ib.Data.id
    Check "un insumo nuevo empieza agotado y en cero" (($ic.Data.estado -eq "AGOTADO") -and ([decimal]$ic.Data.stock -eq 0))

    # compra con costo
    Check "una entrada con cantidad 0 -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 0; costo_total = 100; pago = "FUERA_DE_CAJA" } $token $null).Status -eq 400)
    Check "una entrada con texto en la cantidad -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = "abc"; costo_total = 100; pago = "FUERA_DE_CAJA" } $token $null).Status -eq 400)
    $en = Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 10; costo_total = 150000; pago = "FUERA_DE_CAJA"; nota = "Prueba automatica" } $token $null
    Check "entrada de 10 kg por 150000 -> 201 y stock 10" (($en.Status -eq 201) -and ([decimal]$en.Data.despues -eq 10)) ("estado " + $en.Status + " " + $en.Text)
    Check "el costo promedio queda en 15000 por kg" ([decimal]$en.Data.insumo.costo_promedio -eq 15000) ($en.Text)

    # la compra cuenta como gasto (turnos): sin turno si no salio de la caja, del turno si salio de ella
    Check "una entrada sin decir como se pago -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 1; costo_total = 100 } $token $null).Status -eq 400)
    Check "una entrada con forma de pago desconocida -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 1; costo_total = 100; pago = "CHEQUE" } $token $null).Status -eq 400)
    Check "pagada de la caja y sin costo -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 1; pago = "CAJA" } $token $null).Status -eq 400)
    Check "costo con decimales o en cero -> 400" (((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 1; costo_total = 10.5; pago = "CAJA" } $token $null).Status -eq 400) -and ((Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idC; cantidad = 1; costo_total = 0; pago = "CAJA" } $token $null).Status -eq 400))
    Check "esa entrada quedo anotada como gasto sin turno" (($en.Data.gasto.estado -eq "SIN_TURNO") -and ($en.Data.gasto.gasto_id -gt 0)) ($en.Text)
    $hoyG = (Get-Date).ToString("yyyy-MM-dd")
    $rg = Invoke-Api "GET" "$TurnosUrl/gastos/resumen?desde=$hoyG&hasta=$hoyG" $null $token $null
    $gMio = @($rg.Data.lista) | Where-Object { $_.motivo -like "*$nCarne*" } | Select-Object -First 1
    Check "el gasto sale en las estadisticas, fuera de caja y con la categoria de proveedores" (($null -ne $gMio) -and ($null -eq $gMio.turno_id) -and ([decimal]$gMio.valor -eq 150000) -and ($gMio.categoria -eq "Proveedores e insumos")) ($rg.Text)
    $tAdmin = (Invoke-Api "GET" "$TurnosUrl/turnos/actual" $null $token $null).Data.turno
    # otro insumo de prueba para no mover el stock de la carne (las pruebas de abajo cuentan con 10 kg)
    $igr = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = "ZZ Prueba gasto $suf"; unidad = "kg"; tipo = "COMPRADO" } $token $null
    $idG = if ($igr.Status -eq 201) { [int]$igr.Data.id } else { $idC }
    $ec = Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idG; cantidad = 1; costo_total = 15000; pago = "CAJA"; nota = "Prueba automatica" } $token $null
    $estEsperado = if ($tAdmin) { "TURNO" } else { "SIN_TURNO" }
    Check "pagada de la caja: gasto del turno si hay turno abierto, y si no sin turno" (($ec.Status -eq 201) -and ($ec.Data.gasto.estado -eq $estEsperado)) ("estado " + $ec.Status + " " + $ec.Text)
    $esv = Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idG; cantidad = 1; pago = "FUERA_DE_CAJA"; nota = "Prueba automatica" } $token $null
    if ($tAdmin) {
      Check "sin costo y fuera de la caja (con turno abierto) -> 201, sin gasto y el costo promedio no cambia" (($esv.Status -eq 201) -and ($esv.Data.gasto.estado -eq "NINGUNO") -and ([decimal]$esv.Data.insumo.costo_promedio -eq [decimal]$ec.Data.insumo.costo_promedio)) ("estado " + $esv.Status + " " + $esv.Text)
    } else {
      Check "sin costo y sin turno abierto -> 400 (la compra no se pierde de los gastos)" ($esv.Status -eq 400) ("estado " + $esv.Status + " " + $esv.Text)
    }
    if ($gMio) {
      Check "sin token no se quita un gasto -> 401" ((Invoke-Api "DELETE" "$TurnosUrl/gastos/sin-turno/$($gMio.id)" $null $null $null).Status -eq 401)
      Check "quitar un gasto sin turno (ADMIN) -> 200" ((Invoke-Api "DELETE" "$TurnosUrl/gastos/sin-turno/$($gMio.id)" $null $token $null).Status -eq 200)
      Check "quitarlo otra vez -> 404" ((Invoke-Api "DELETE" "$TurnosUrl/gastos/sin-turno/$($gMio.id)" $null $token $null).Status -eq 404)
    }
    Check "las compras de inventario no se anotan solas desde fuera: /gastos/de-compra sin clave interna -> 403" ((Invoke-Api "POST" "$TurnosUrl/gastos/de-compra" @{ motivo = "Compra de prueba"; valor = 1000; desde_caja = $false } $token $null).Status -eq 403)
    Check "quitar el gasto de una compra sin la clave interna -> 403 (ni ADMIN desde el navegador)" ((Invoke-Api "DELETE" "$TurnosUrl/gastos/de-compra/1" $null $token $null).Status -eq 403)

    # anular un ingreso: resta lo que entro, deja el motivo y quita el gasto de esa compra
    $ia = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = "ZZ Prueba anular $suf"; unidad = "kg"; tipo = "COMPRADO" } $token $null
    if ($ia.Status -eq 201) {
      $idA = [int]$ia.Data.id
      $ea = Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idA; cantidad = 2; costo_total = 8000; pago = "FUERA_DE_CAJA"; nota = "Prueba automatica" } $token $null
      Check "ingreso de 2 kg por 8000 (fuera de caja) -> 201 con su gasto" (($ea.Status -eq 201) -and ($ea.Data.gasto.gasto_id -gt 0)) ("estado " + $ea.Status + " " + $ea.Text)
      $movA = [int]$ea.Data.movimiento_id
      $anUrl = "$InventarioUrl/inventario/movimientos/$movA/anular"
      Check "anular sin token -> 401" ((Invoke-Api "POST" $anUrl @{ motivo = "Prueba de anulacion" } $null $null).Status -eq 401)
      Check "anular sin motivo -> 400" ((Invoke-Api "POST" $anUrl @{} $token $null).Status -eq 400)
      Check "anular con un motivo de 2 letras -> 400" ((Invoke-Api "POST" $anUrl @{ motivo = "ab" } $token $null).Status -eq 400)
      Check "anular un movimiento que no existe -> 404" ((Invoke-Api "POST" "$InventarioUrl/inventario/movimientos/999999999/anular" @{ motivo = "Prueba de anulacion" } $token $null).Status -eq 404)
      $hoyA = (Get-Date).ToString("yyyy-MM-dd")
      $rA1 = Invoke-Api "GET" "$TurnosUrl/gastos/resumen?desde=$hoyA&hasta=$hoyA" $null $token $null
      Check "antes de anular, el gasto de esa compra esta en las estadisticas" (@(@($rA1.Data.lista) | Where-Object { $_.motivo -like "*ZZ Prueba anular $suf*" }).Count -eq 1) ($rA1.Text)
      $an = Invoke-Api "POST" $anUrl @{ motivo = "Prueba de anulacion" } $token $null
      Check "anular el ingreso (ADMIN) -> 201, el stock vuelve a 0 y el gasto se quita" (($an.Status -eq 201) -and ([decimal]$an.Data.despues -eq 0) -and ($an.Data.gasto.estado -eq "QUITADO")) ("estado " + $an.Status + " " + $an.Text)
      $rA2 = Invoke-Api "GET" "$TurnosUrl/gastos/resumen?desde=$hoyA&hasta=$hoyA" $null $token $null
      Check "el gasto ya no sale en las estadisticas" (@(@($rA2.Data.lista) | Where-Object { $_.motivo -like "*ZZ Prueba anular $suf*" }).Count -eq 0) ($rA2.Text)
      $hA = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idA/movimientos" $null $token $null
      $hIng = @($hA.Data.movimientos) | Where-Object { $_.id -eq $movA } | Select-Object -First 1
      $hAnu = @($hA.Data.movimientos) | Where-Object { $_.tipo -eq "ANULACION_COMPRA" } | Select-Object -First 1
      Check "el historial deja el ingreso marcado como anulado, con el motivo y quien lo anulo" (($null -ne $hIng) -and ($hIng.anulado -eq $true) -and ($hIng.anulacion.motivo -eq "Prueba de anulacion") -and ($hIng.puede_anular -eq $false)) ($hA.Text)
      Check "y un movimiento de anulacion que resta lo que habia entrado" (($null -ne $hAnu) -and ([decimal]$hAnu.cantidad -eq -2) -and ($hAnu.anula_id -eq $movA)) ($hA.Text)
      Check "anularlo otra vez -> 409" ((Invoke-Api "POST" $anUrl @{ motivo = "Prueba de anulacion" } $token $null).Status -eq 409)
      if ($hAnu) { Check "anular la propia anulacion -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/movimientos/$($hAnu.id)/anular" @{ motivo = "Prueba de anulacion" } $token $null).Status -eq 400) }

      # si ya se uso parte de esa mercancia, no se puede anular (y el gasto se queda)
      $eb = Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idA; cantidad = 3; costo_total = 9000; pago = "FUERA_DE_CAJA"; nota = "Prueba automatica" } $token $null
      $null = Invoke-Api "POST" "$InventarioUrl/inventario/mermas" @{ insumo_id = $idA; cantidad = 2; motivo = "Prueba: se uso parte" } $token $null
      $anB = Invoke-Api "POST" "$InventarioUrl/inventario/movimientos/$([int]$eb.Data.movimiento_id)/anular" @{ motivo = "Prueba de anulacion" } $token $null
      Check "con parte ya usada (quedan 1 de 3) no se puede anular -> 409" (($anB.Status -eq 409) -and ($anB.Text -match "ya solo quedan")) ("estado " + $anB.Status + " " + $anB.Text)
      $rA3 = Invoke-Api "GET" "$TurnosUrl/gastos/resumen?desde=$hoyA&hasta=$hoyA" $null $token $null
      Check "y su gasto sigue en las estadisticas" (@(@($rA3.Data.lista) | Where-Object { $_.motivo -like "*ZZ Prueba anular $suf*" }).Count -eq 1) ($rA3.Text)
    } else {
      Check "crear el insumo de prueba para anular ingresos -> 201" $false ("estado " + $ia.Status + " " + $ia.Text)
    }

    # produccion: 4 kg -> 20 bolsas de 150 g
    $pr = Invoke-Api "POST" "$InventarioUrl/inventario/producciones" @{ origen_id = $idC; cantidad_usada = 4; resultado_id = $idB; cantidad_obtenida = 20; peso_por_unidad = 0.15 } $token $null
    Check "producir 20 bolsas con 4 kg -> 201" ($pr.Status -eq 201) ("estado " + $pr.Status + " " + $pr.Text)
    Check "la produccion calcula la perdida (4 - 20 x 0.15 = 1 kg)" ([decimal]$pr.Data.perdida -eq 1) ($pr.Text)
    Check "la carne baja a 6 y las bolsas suben a 20" (([decimal]$pr.Data.origen.stock -eq 6) -and ([decimal]$pr.Data.resultado.stock -eq 20)) ($pr.Text)
    Check "cada bolsa cuesta 3000 (4 kg x 15000 / 20)" ([decimal]$pr.Data.resultado.costo_promedio -eq 3000) ($pr.Text)
    Check "producir mas de lo que hay -> 409" ((Invoke-Api "POST" "$InventarioUrl/inventario/producciones" @{ origen_id = $idC; cantidad_usada = 100; resultado_id = $idB; cantidad_obtenida = 500 } $token $null).Status -eq 409)
    Check "producir el mismo insumo en si mismo -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/producciones" @{ origen_id = $idC; cantidad_usada = 1; resultado_id = $idC; cantidad_obtenida = 1 } $token $null).Status -eq 400)

    # merma y conteo
    $me = Invoke-Api "POST" "$InventarioUrl/inventario/mermas" @{ insumo_id = $idB; cantidad = 1; motivo = "Prueba automatica" } $token $null
    Check "merma de 1 bolsa -> 201 y quedan 19" (($me.Status -eq 201) -and ([decimal]$me.Data.despues -eq 19)) ("estado " + $me.Status + " " + $me.Text)
    Check "merma sin motivo -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/mermas" @{ insumo_id = $idB; cantidad = 1 } $token $null).Status -eq 400)
    Check "merma de mas de lo que hay -> 409" ((Invoke-Api "POST" "$InventarioUrl/inventario/mermas" @{ insumo_id = $idB; cantidad = 5000; motivo = "Prueba automatica" } $token $null).Status -eq 409)
    $co = Invoke-Api "POST" "$InventarioUrl/inventario/conteos" @{ items = @(@{ insumo_id = $idB; contado = 18 }); nota = "Prueba automatica" } $token $null
    Check "conteo fisico: se cuentan 18 y el sistema decia 19 -> 201 con diferencia -1" (($co.Status -eq 201) -and ([decimal](@($co.Data.cambios)[0].diferencia) -eq -1)) ("estado " + $co.Status + " " + $co.Text)
    Check "un conteo con un insumo repetido -> 400" ((Invoke-Api "POST" "$InventarioUrl/inventario/conteos" @{ items = @(@{ insumo_id = $idB; contado = 1 }, @{ insumo_id = $idB; contado = 2 }) } $token $null).Status -eq 400)

    # receta + pedido: el descuento ocurre al enviar el pedido a cocina
    $pi = Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ prueba inventario"; precio = 10000; categoria = "Extras"; descripcion = "se borra al final"; imagen = "" } $token $null
    Check "crear un producto de prueba -> 201" ($pi.Status -eq 201) ("estado " + $pi.Status + " " + $pi.Text)
    if ($pi.Status -eq 201) {
      $piId = [int]$pi.Data.producto.id
      Check "una receta con un insumo repetido -> 400" ((Invoke-Api "PUT" "$InventarioUrl/inventario/recetas/$piId" @{ ingredientes = @(@{ insumo_id = $idB; cantidad = 1 }, @{ insumo_id = $idB; cantidad = 2 }) } $token $null).Status -eq 400)
      Check "una receta con un insumo que no existe -> 404" ((Invoke-Api "PUT" "$InventarioUrl/inventario/recetas/$piId" @{ ingredientes = @(@{ insumo_id = 99999999; cantidad = 1 }) } $token $null).Status -eq 404)
      $rp = Invoke-Api "PUT" "$InventarioUrl/inventario/recetas/$piId" @{ ingredientes = @(@{ insumo_id = $idB; cantidad = 1 }) } $token $null
      Check "guardar la receta (1 bolsa por producto) -> 200" ($rp.Status -eq 200) ("estado " + $rp.Status + " " + $rp.Text)
      $rl = Invoke-Api "GET" "$InventarioUrl/inventario/recetas" $null $token $null
      $recetaMia = @($rl.Data) | Where-Object { [int]$_.producto_id -eq $piId } | Select-Object -First 1
      Check "la receta aparece con su costo (3000)" (($null -ne $recetaMia) -and ([decimal]$recetaMia.costo -eq 3000)) ($rl.Text)

      $op = Nueva-Orden $token $piId 3
      Check "tomar un pedido de 3 con receta -> 201 y trae avisos_inventario" (($op.Status -eq 201) -and ($null -ne $op.Data.PSObject.Properties["avisos_inventario"])) ("estado " + $op.Status + " " + $op.Text)
      if ($op.Status -eq 201) {
        $ordId = [int64]$op.Data.orden_id
        $h1 = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos" $null $token $null
        Check "el pedido descuento 3 bolsas (18 -> 15)" ([decimal]$h1.Data.insumo.stock -eq 15) ($h1.Text)
        $mov = @($h1.Data.movimientos) | Where-Object { $_.referencia -eq "ORD-$ordId-T1" } | Select-Object -First 1
        Check "queda el movimiento del pedido con su referencia" (($null -ne $mov) -and ($mov.tipo -eq "VENTA") -and ([decimal]$mov.cantidad -eq -3)) ($h1.Text)

        $t2 = Agregar-Productos $token $ordId $piId 2
        Check "agregar una tanda de 2 -> 201" ($t2.Status -eq 201) ("estado " + $t2.Status + " " + $t2.Text)
        $h2 = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos" $null $token $null
        Check "la tanda descuento 2 bolsas mas (15 -> 13)" ([decimal]$h2.Data.insumo.stock -eq 13) ($h2.Text)

        # cancelar: lo de una tanda vieja ya salio (no vuelve); lo de la ultima tanda, si
        $od = Obtener-Orden $token $ordId
        $lineas = @($od.Data.detalle) | Sort-Object { [int]$_.ronda }
        if (@($lineas).Count -eq 2) {
          $null = Invoke-Api "POST" "$OrdenesUrl/ordenes/$ordId/cancelar-producto" @{ detalle_id = [int64]$lineas[0].id; motivo = "Prueba automatica (verificar_flujo)" } $token $null
          $h3 = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos" $null $token $null
          Check "cancelar un producto de la primera tanda NO devuelve (ya salio de cocina)" ([decimal]$h3.Data.insumo.stock -eq 13) ($h3.Text)
          $null = Invoke-Api "POST" "$OrdenesUrl/ordenes/$ordId/cancelar-producto" @{ detalle_id = [int64]$lineas[1].id; motivo = "Prueba automatica (verificar_flujo)" } $token $null
          $h4 = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos" $null $token $null
          Check "cancelar el de la ultima tanda, aun en preparacion, devuelve 2 bolsas (13 -> 15)" ([decimal]$h4.Data.insumo.stock -eq 15) ($h4.Text)
        } else {
          $null = Cambiar-Estado $token $ordId "CANCELADA"
        }

        # un pedido de una sola tanda cancelado en preparacion devuelve todo
        $o2 = Nueva-Orden $token $piId 4
        if ($o2.Status -eq 201) {
          $h5 = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos" $null $token $null
          Check "otro pedido de 4 descuenta (15 -> 11)" ([decimal]$h5.Data.insumo.stock -eq 11) ($h5.Text)
          $cc = Cambiar-Estado $token ([int64]$o2.Data.orden_id) "CANCELADA"
          Check "cancelar el pedido completo en preparacion -> 200" ($cc.Status -eq 200) ("estado " + $cc.Status + " " + $cc.Text)
          $h6 = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos" $null $token $null
          Check "y devuelve sus 4 bolsas (11 -> 15)" ([decimal]$h6.Data.insumo.stock -eq 15) ($h6.Text)
        }

        # coherencia: el stock siempre es la suma de sus movimientos
        $hf = Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB/movimientos?limite=500" $null $token $null
        $suma = [decimal]0
        foreach ($mv in @($hf.Data.movimientos)) { $suma += [decimal]$mv.cantidad }
        Check "el stock de las bolsas es la suma de sus movimientos" ($suma -eq [decimal]$hf.Data.insumo.stock) ("suma $suma, stock " + $hf.Data.insumo.stock)
      }

      Check "eliminar un insumo que esta en una receta -> 409 (y sigue ahi)" (((Invoke-Api "DELETE" "$InventarioUrl/inventario/insumos/$idB" $null $token $null).Status -eq 409) -and (@((Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $token $null).Data | Where-Object { [int]$_.id -eq $idB }).Count -eq 1))

      # limpieza: se quita la receta, el producto y los insumos de prueba dejan de verse
      $null = Invoke-Api "PUT" "$InventarioUrl/inventario/recetas/$piId" @{ ingredientes = @() } $token $null
      $null = Invoke-Api "DELETE" "$ProductosUrl/productos/$piId" $null $token $null
    }
    # --- editar y eliminar: se borra lo que nunca se uso, se archiva lo que ya tiene historial ---
    $nBorrar = "ZZ Prueba borrar $suf"
    $nArchivar = "ZZ Prueba archivar $suf"
    $ib1 = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = $nBorrar; unidad = "kg" } $token $null
    $ib2 = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = $nArchivar; unidad = "kg" } $token $null
    Check "crear dos insumos para probar eliminar -> 201" (($ib1.Status -eq 201) -and ($ib2.Status -eq 201)) ("estados " + $ib1.Status + "/" + $ib2.Status)
    if (($ib1.Status -eq 201) -and ($ib2.Status -eq 201)) {
      $idB1 = [int]$ib1.Data.id
      $idB2 = [int]$ib2.Data.id
      $ed = Invoke-Api "PATCH" "$InventarioUrl/inventario/insumos/$idB1" @{ nombre = "$nBorrar editado"; minimo = 3 } $token $null
      Check "editar nombre y minimo -> 200" (($ed.Status -eq 200) -and ($ed.Data.nombre -eq "$nBorrar editado") -and ([decimal]$ed.Data.minimo -eq 3)) ("estado " + $ed.Status + " " + $ed.Text)
      $lista = Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $token $null
      Check "la lista marca que un insumo sin historial no tiene movimientos" ((@($lista.Data | Where-Object { [int]$_.id -eq $idB1 })[0].tiene_movimientos) -eq $false)
      $dl = Invoke-Api "DELETE" "$InventarioUrl/inventario/insumos/$idB1" $null $token $null
      Check "eliminar un insumo que nunca se uso -> 200 y se borra" (($dl.Status -eq 200) -and ($dl.Data.eliminado -eq $true) -and (@((Invoke-Api "GET" "$InventarioUrl/inventario/insumos?todos=1" $null $token $null).Data | Where-Object { [int]$_.id -eq $idB1 }).Count -eq 0)) ("estado " + $dl.Status + " " + $dl.Text)
      Check "eliminarlo otra vez -> 404" ((Invoke-Api "DELETE" "$InventarioUrl/inventario/insumos/$idB1" $null $token $null).Status -eq 404)
      Check "eliminar con un id mal escrito -> 400" ((Invoke-Api "DELETE" "$InventarioUrl/inventario/insumos/abc" $null $token $null).Status -eq 400)
      $null = Invoke-Api "POST" "$InventarioUrl/inventario/entradas" @{ insumo_id = $idB2; cantidad = 2; costo_total = 4000; pago = "FUERA_DE_CAJA"; nota = "prueba de archivar" } $token $null
      $la = Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $token $null
      Check "con una compra, la lista marca que ya tiene movimientos" ((@($la.Data | Where-Object { [int]$_.id -eq $idB2 })[0].tiene_movimientos) -eq $true)
      Check "cambiar la unidad de uno con movimientos -> 409" ((Invoke-Api "PATCH" "$InventarioUrl/inventario/insumos/$idB2" @{ unidad = "litro" } $token $null).Status -eq 409)
      $ar = Invoke-Api "DELETE" "$InventarioUrl/inventario/insumos/$idB2" $null $token $null
      Check "eliminar uno con historial -> 200 y queda archivado, no borrado" (($ar.Status -eq 200) -and ($ar.Data.archivado -eq $true) -and ($ar.Data.insumo.activo -eq $false)) ("estado " + $ar.Status + " " + $ar.Text)
      Check "el archivado no sale en las existencias pero si con todos=1 y conserva su historial" ((@((Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $token $null).Data | Where-Object { [int]$_.id -eq $idB2 }).Count -eq 0) -and (@((Invoke-Api "GET" "$InventarioUrl/inventario/insumos?todos=1" $null $token $null).Data | Where-Object { [int]$_.id -eq $idB2 }).Count -eq 1) -and (@((Invoke-Api "GET" "$InventarioUrl/inventario/insumos/$idB2/movimientos" $null $token $null).Data.movimientos).Count -ge 1))
      $dup = Invoke-Api "POST" "$InventarioUrl/inventario/insumos" @{ nombre = $nArchivar; unidad = "kg" } $token $null
      Check "crear uno con el nombre de un archivado -> 409 que avisa donde restaurarlo" (($dup.Status -eq 409) -and ($dup.Text -like "*archivado*")) ("estado " + $dup.Status + " " + $dup.Text)
      $rs = Invoke-Api "PATCH" "$InventarioUrl/inventario/insumos/$idB2" @{ activo = $true } $token $null
      Check "restaurar el archivado -> 200 y vuelve a las existencias" (($rs.Status -eq 200) -and ($rs.Data.activo -eq $true) -and (@((Invoke-Api "GET" "$InventarioUrl/inventario/insumos" $null $token $null).Data | Where-Object { [int]$_.id -eq $idB2 }).Count -eq 1))
      $null = Invoke-Api "PATCH" "$InventarioUrl/inventario/insumos/$idB2" @{ activo = $false } $token $null
    }
    Check "desactivar los insumos de prueba -> 200" (((Invoke-Api "PATCH" "$InventarioUrl/inventario/insumos/$idB" @{ activo = $false } $token $null).Status -eq 200) -and ((Invoke-Api "PATCH" "$InventarioUrl/inventario/insumos/$idC" @{ activo = $false } $token $null).Status -eq 200))
  }
}

Titulo "14c. Gastos (categorias, fijos, estadisticas) y productos mas vendidos"
$gcBase = Invoke-Api "GET" "$TurnosUrl/gastos/categorias?todas=1" $null $token $null
if (($gcBase.Status -eq 0) -or ($gcBase.Status -eq 404)) {
  Write-Host "  (no existen las rutas de gastos en ${TurnosUrl}: se omite esta parte. Aplica la migracion 015 y reconstruye turnos)" -ForegroundColor Yellow
} else {
  $script:gastosProbados = $true
  $sufG = [guid]::NewGuid().ToString().Substring(0, 6)
  $nCat = "ZZ Prueba cat $sufG"
  $nFijo = "ZZ Prueba fijo $sufG"
  Check "listar las categorias (ADMIN, todas) -> 200 y trae las de ejemplo" (($gcBase.Status -eq 200) -and (@($gcBase.Data.lista).Count -ge 1)) ("estado " + $gcBase.Status + " " + $gcBase.Text)
  Check "sin token no se ven las categorias -> 401" ((Invoke-Api "GET" "$TurnosUrl/gastos/categorias" $null $null $null).Status -eq 401)
  Check "una categoria de un solo caracter -> 400" ((Invoke-Api "POST" "$TurnosUrl/gastos/categorias" @{ nombre = "a" } $token $null).Status -eq 400)
  $cc = Invoke-Api "POST" "$TurnosUrl/gastos/categorias" @{ nombre = $nCat } $token $null
  Check "crear una categoria -> 201" (($cc.Status -eq 201) -and ($cc.Data.activa -eq $true)) ("estado " + $cc.Status + " " + $cc.Text)
  Check "la misma categoria con otras mayusculas -> 409" ((Invoke-Api "POST" "$TurnosUrl/gastos/categorias" @{ nombre = $nCat.ToUpper() } $token $null).Status -eq 409)
  $idCat = 0
  if ($cc.Status -eq 201) { $idCat = [int]$cc.Data.id }
  if ($idCat -gt 0) {
    Check "desactivar la categoria -> 200" ((Invoke-Api "PATCH" "$TurnosUrl/gastos/categorias/$idCat" @{ activa = $false } $token $null).Data.activa -eq $false)
    Check "crearla otra vez la reactiva (200)" (((Invoke-Api "POST" "$TurnosUrl/gastos/categorias" @{ nombre = $nCat } $token $null)).Data.reactivada -eq $true)
    Check "PATCH sin cambios -> 400" ((Invoke-Api "PATCH" "$TurnosUrl/gastos/categorias/$idCat" @{} $token $null).Status -eq 400)
    Check "una categoria que no existe -> 404" ((Invoke-Api "PATCH" "$TurnosUrl/gastos/categorias/999999999" @{ activa = $true } $token $null).Status -eq 404)
  }

  # --- cajero de prueba: ve las categorias activas, pero no administra ni ve estadisticas ---
  $correoG = "cajero.prueba.gastos@perrones.local"
  $passG = "Cajero123!"
  $gId = 0
  $ug = Invoke-Api "POST" "$UsuariosUrl/usuarios" @{ nombre = "Prueba"; apellido = "Gastos"; correo = $correoG; telefono = "3000000005"; password = $passG; rol = "CAJERO" } $token $null
  if ($ug.Status -eq 201) {
    $gId = [int]$ug.Data.insertId
  } else {
    $previoG = @((Invoke-Api "GET" "$UsuariosUrl/usuarios" $null $token $null).Data) | Where-Object { $_.correo -eq $correoG } | Select-Object -First 1
    if ($previoG) { $gId = [int]$previoG.id }
  }
  $lg = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $correoG; password = $passG } $null $null
  Check "crear el cajero de prueba de gastos y entrar" (($lg.Status -eq 200) -and $lg.Data.token) ("estado " + $lg.Status + " " + $lg.Text)
  if (($lg.Status -eq 200) -and $lg.Data.token) {
    $tg = $lg.Data.token
    $cl = Invoke-Api "GET" "$TurnosUrl/gastos/categorias" $null $tg $null
    Check "el cajero ve las categorias activas -> 200" (($cl.Status -eq 200) -and (@($cl.Data.lista | Where-Object { $_.activa -eq $false }).Count -eq 0)) ("estado " + $cl.Status)
    Check "el cajero no puede pedir las desactivadas (todas=1 se ignora)" (@((Invoke-Api "GET" "$TurnosUrl/gastos/categorias?todas=1" $null $tg $null).Data.lista | Where-Object { $_.activa -eq $false }).Count -eq 0)
    Check "el cajero no crea categorias -> 403" ((Invoke-Api "POST" "$TurnosUrl/gastos/categorias" @{ nombre = "ZZ Prueba intruso" } $tg $null).Status -eq 403)
    Check "el cajero no ve los gastos fijos -> 403" ((Invoke-Api "GET" "$TurnosUrl/gastos/fijos" $null $tg $null).Status -eq 403)
    Check "el cajero no crea gastos fijos -> 403" ((Invoke-Api "POST" "$TurnosUrl/gastos/fijos" @{ nombre = "ZZ Prueba intruso"; valor = 1000 } $tg $null).Status -eq 403)
    Check "el cajero no ve las estadisticas de gastos -> 403" ((Invoke-Api "GET" "$TurnosUrl/gastos/resumen" $null $tg $null).Status -eq 403)
    Check "el cajero no ve los productos mas vendidos -> 403" ((Invoke-Api "GET" "$OrdenesUrl/reportes/productos" $null $tg $null).Status -eq 403)

    # gasto del turno con categoria
    $abG = Invoke-Api "POST" "$TurnosUrl/turnos/abrir" @{ base_efectivo = 0; nota = "prueba de gastos (verificar_flujo)" } $tg $null
    Check "el cajero abre su turno -> 201" ($abG.Status -eq 201) ("estado " + $abG.Status + " " + $abG.Text)
    if (($abG.Status -eq 201) -and ($idCat -gt 0)) {
      $turnoG = [int64]$abG.Data.turno.id
      $script:turnosCreados += $turnoG
      $ggUrl = "$TurnosUrl/turnos/actual/gastos"
      Check "gasto con una categoria que no existe -> 400" ((Invoke-Api "POST" $ggUrl @{ motivo = "Prueba: hielo"; valor = 8000; categoria_id = 999999999 } $tg $null).Status -eq 400)
      Check "gasto con la categoria escrita como texto -> 400" ((Invoke-Api "POST" $ggUrl @{ motivo = "Prueba: hielo"; valor = 8000; categoria_id = "abc" } $tg $null).Status -eq 400)
      $g1 = Invoke-Api "POST" $ggUrl @{ motivo = "Prueba: hielo con categoria"; valor = 8000; categoria_id = $idCat } $tg $null
      Check "gasto con categoria -> 201 y la lista devuelve su nombre" (($g1.Status -eq 201) -and (@($g1.Data.lista)[-1].categoria -eq $nCat)) ("estado " + $g1.Status + " " + $g1.Text)
      $g2 = Invoke-Api "POST" $ggUrl @{ motivo = "Prueba: gasto sin categoria"; valor = 2000 } $tg $null
      Check "gasto sin categoria sigue valiendo -> 201 y la categoria queda vacia" (($g2.Status -eq 201) -and ($null -eq @($g2.Data.lista)[-1].categoria)) ("estado " + $g2.Status + " " + $g2.Text)
      Check "una categoria desactivada no se puede usar en un gasto -> 400" (((Invoke-Api "PATCH" "$TurnosUrl/gastos/categorias/$idCat" @{ activa = $false } $token $null).Status -eq 200) -and ((Invoke-Api "POST" $ggUrl @{ motivo = "Prueba: con categoria apagada"; valor = 1000; categoria_id = $idCat } $tg $null).Status -eq 400))
      $null = Invoke-Api "PATCH" "$TurnosUrl/gastos/categorias/$idCat" @{ activa = $true } $token $null
    }

    # --- gastos fijos ---
    $fUrl = "$TurnosUrl/gastos/fijos"
    Check "fijo sin nombre -> 400" ((Invoke-Api "POST" $fUrl @{ valor = 1000 } $token $null).Status -eq 400)
    Check "fijo de valor 0 -> 400" ((Invoke-Api "POST" $fUrl @{ nombre = $nFijo; valor = 0 } $token $null).Status -eq 400)
    Check "fijo con decimales -> 400" ((Invoke-Api "POST" $fUrl @{ nombre = $nFijo; valor = 10.5 } $token $null).Status -eq 400)
    Check "fijo con periodicidad inventada -> 400" ((Invoke-Api "POST" $fUrl @{ nombre = $nFijo; valor = 1000; periodicidad = "ANUAL" } $token $null).Status -eq 400)
    Check "fijo con fecha imposible -> 400" ((Invoke-Api "POST" $fUrl @{ nombre = $nFijo; valor = 1000; desde = "2026-02-31" } $token $null).Status -eq 400)
    Check "fijo con una categoria que no existe -> 400" ((Invoke-Api "POST" $fUrl @{ nombre = $nFijo; valor = 1000; categoria_id = 999999999 } $token $null).Status -eq 400)
    $f1 = Invoke-Api "POST" $fUrl @{ nombre = $nFijo; valor = 1000000; periodicidad = "MENSUAL"; desde = "2026-01-01"; categoria_id = $idCat } $token $null
    Check "crear un fijo mensual de 1.000.000 desde enero -> 201 y vigente" (($f1.Status -eq 201) -and ($f1.Data.vigente -eq $true) -and ($f1.Data.categoria -eq $nCat)) ("estado " + $f1.Status + " " + $f1.Text)
    $f2 = Invoke-Api "POST" $fUrl @{ nombre = ($nFijo + " semanal"); valor = 70000; periodicidad = "SEMANAL"; desde = "2026-01-01" } $token $null
    Check "crear un fijo semanal de 70.000 -> 201" ($f2.Status -eq 201) ("estado " + $f2.Status + " " + $f2.Text)
    if (($f1.Status -eq 201) -and ($f2.Status -eq 201)) {
      $idF1 = [int]$f1.Data.id
      $idF2 = [int]$f2.Data.id
      $lf = Invoke-Api "GET" $fUrl $null $token $null
      Check "la lista de fijos trae la fecha de hoy y los dos nuevos" (($lf.Status -eq 200) -and $lf.Data.hoy -and (@($lf.Data.lista | Where-Object { $_.nombre -like "ZZ Prueba fijo $sufG*" }).Count -eq 2)) ("estado " + $lf.Status)
      $hoyG = [string]$lf.Data.hoy

      # estadisticas: un mes completo suma EXACTO el valor
      $rUrl = "$TurnosUrl/gastos/resumen"
      Check "estadisticas con el rango al reves -> 400" ((Invoke-Api "GET" "${rUrl}?desde=2026-02-10&hasta=2026-02-01" $null $token $null).Status -eq 400)
      Check "estadisticas con fecha mal escrita -> 400" ((Invoke-Api "GET" "${rUrl}?desde=hoy" $null $token $null).Status -eq 400)
      Check "estadisticas de mas de 366 dias -> 400" ((Invoke-Api "GET" "${rUrl}?desde=2025-01-01&hasta=2026-12-31" $null $token $null).Status -eq 400)
      $rEne = Invoke-Api "GET" "${rUrl}?desde=2026-01-01&hasta=2026-01-31" $null $token $null
      Check "estadisticas de enero -> 200" ($rEne.Status -eq 200) ("estado " + $rEne.Status + " " + $rEne.Text)
      if ($rEne.Status -eq 200) {
        $mEne = @($rEne.Data.fijos_detalle | Where-Object { $_.id -eq $idF1 })
        Check "enero completo: el fijo mensual suma exactamente 1.000.000" (($mEne.Count -eq 1) -and ([int64]$mEne[0].causado -eq 1000000)) ("causado " + ($mEne | ForEach-Object { $_.causado }))
        Check "enero: 31 dias en la grafica y total = variables + fijos" ((@($rEne.Data.por_dia).Count -eq 31) -and ([int64]$rEne.Data.total -eq ([int64]$rEne.Data.variables.total + [int64]$rEne.Data.fijos.total)))
        $sumCat = 0
        foreach ($c in @($rEne.Data.por_categoria)) { $sumCat += [int64]$c.total }
        Check "enero: la suma de las categorias es el total" ($sumCat -eq [int64]$rEne.Data.total) ("categorias " + $sumCat + " total " + $rEne.Data.total)
        Check "enero: viene el resumen del periodo anterior para comparar" (($null -ne $rEne.Data.anterior) -and ($rEne.Data.anterior.hasta -eq "2025-12-31"))
      }
      $rSem = Invoke-Api "GET" "${rUrl}?desde=2026-01-05&hasta=2026-01-11" $null $token $null
      $mSem = @($rSem.Data.fijos_detalle | Where-Object { $_.id -eq $idF2 })
      Check "una semana de lunes a domingo: el fijo semanal suma exactamente 70.000" (($rSem.Status -eq 200) -and ($mSem.Count -eq 1) -and ([int64]$mSem[0].causado -eq 70000)) ("estado " + $rSem.Status)
      $rHoy = Invoke-Api "GET" "${rUrl}?desde=$hoyG&hasta=$hoyG" $null $token $null
      $cHoy = @($rHoy.Data.por_categoria | Where-Object { $_.nombre -eq $nCat })
      Check "hoy: el gasto del turno aparece en su categoria (8.000 variables)" (($rHoy.Status -eq 200) -and ($cHoy.Count -eq 1) -and ([int64]$cHoy[0].variables -eq 8000)) ("estado " + $rHoy.Status + " " + $rHoy.Text)
      Check "hoy: la lista trae los gastos de los turnos con su categoria" (@($rHoy.Data.lista | Where-Object { $_.categoria -eq $nCat }).Count -ge 1)

      # cambiar el valor desde junio: lo anterior no se reescribe
      Check "cambiar el valor con 0 -> 400" ((Invoke-Api "POST" "$fUrl/$idF1/valor" @{ valor = 0 } $token $null).Status -eq 400)
      $cv = Invoke-Api "POST" "$fUrl/$idF1/valor" @{ valor = 1200000; desde = "2026-06-01" } $token $null
      Check "cambiar el valor a 1.200.000 desde junio -> 200 y nace un registro nuevo" (($cv.Status -eq 200) -and ([int]$cv.Data.id -ne $idF1) -and ([int64]$cv.Data.valor -eq 1200000)) ("estado " + $cv.Status + " " + $cv.Text)
      if ($cv.Status -eq 200) {
        $idF1b = [int]$cv.Data.id
        $rMay = Invoke-Api "GET" "${rUrl}?desde=2026-05-01&hasta=2026-05-31" $null $token $null
        $sMay = 0
        foreach ($d in @($rMay.Data.fijos_detalle | Where-Object { $_.nombre -eq $nFijo })) { $sMay += [int64]$d.causado }
        Check "mayo sigue costando 1.000.000 (el pasado no cambia)" ($sMay -eq 1000000) ("mayo " + $sMay)
        $rJun = Invoke-Api "GET" "${rUrl}?desde=2026-06-01&hasta=2026-06-30" $null $token $null
        $sJun = 0
        foreach ($d in @($rJun.Data.fijos_detalle | Where-Object { $_.nombre -eq $nFijo })) { $sJun += [int64]$d.causado }
        Check "junio ya cuesta 1.200.000" ($sJun -eq 1200000) ("junio " + $sJun)

        $te = Invoke-Api "POST" "$fUrl/$idF1b/terminar" @{ hasta = "2026-06-30" } $token $null
        Check "terminar el fijo hasta el 30 de junio -> 200" (($te.Status -eq 200) -and ($te.Data.hasta -eq "2026-06-30")) ("estado " + $te.Status + " " + $te.Text)
        $rJul = Invoke-Api "GET" "${rUrl}?desde=2026-07-01&hasta=2026-07-31" $null $token $null
        Check "julio ya no cuenta ese fijo" (@($rJul.Data.fijos_detalle | Where-Object { $_.nombre -eq $nFijo }).Count -eq 0)
        Check "terminar antes de empezar -> 400" ((Invoke-Api "POST" "$fUrl/$idF1b/terminar" @{ hasta = "2020-01-01" } $token $null).Status -eq 400)
        Check "cambiar el valor de uno que ya termino antes de esa fecha -> 409" ((Invoke-Api "POST" "$fUrl/$idF1b/valor" @{ valor = 5000; desde = "2027-01-01" } $token $null).Status -eq 409)
        $null = Invoke-Api "DELETE" "$fUrl/$idF1b" $null $token $null
      }
      $pa = Invoke-Api "PATCH" "$fUrl/$idF2" @{ nombre = ($nFijo + " renombrado"); categoria_id = $null } $token $null
      Check "editar nombre y quitar la categoria -> 200" (($pa.Status -eq 200) -and ($pa.Data.nombre -like "*renombrado") -and ($null -eq $pa.Data.categoria_id)) ("estado " + $pa.Status + " " + $pa.Text)
      Check "PATCH de un fijo que no existe -> 404" ((Invoke-Api "PATCH" "$fUrl/999999999" @{ nombre = "ZZ Prueba nada" } $token $null).Status -eq 404)
      Check "borrar el fijo semanal -> 200" ((Invoke-Api "DELETE" "$fUrl/$idF2" $null $token $null).Status -eq 200)
      Check "borrarlo otra vez -> 404" ((Invoke-Api "DELETE" "$fUrl/$idF2" $null $token $null).Status -eq 404)
      Check "borrar el fijo mensual -> 200" ((Invoke-Api "DELETE" "$fUrl/$idF1" $null $token $null).Status -eq 200)
    }

    # --- productos mas vendidos (servicio ordenes) ---
    if ($abG.Status -eq 201) {
      $rpv = Invoke-Api "POST" "$ProductosUrl/productos" @{ nombre = "ZZ prueba vendidos $sufG"; precio = 2000; categoria = "Extras"; descripcion = "se borra al final"; imagen = "" } $token $null
      Check "crear un producto de prueba para el ranking" ($rpv.Status -eq 201) ("estado " + $rpv.Status + " " + $rpv.Text)
      if ($rpv.Status -eq 201) {
        $pidV = [int]$rpv.Data.producto.id
        $oV1 = Nueva-Orden $tg $pidV 3
        $fV1 = Facturar $tg ([int64]$oV1.Data.orden_id) @(@{ metodo_pago = "EFECTIVO"; valor = 6000 }) 0 $null
        $oV2 = Nueva-Orden $tg $pidV 5
        Check "una venta cobrada (3 x 2.000) y un pedido sin cobrar (5)" (($oV1.Status -eq 201) -and ($fV1.Status -eq 201) -and ($oV2.Status -eq 201)) ("estados " + $oV1.Status + "," + $fV1.Status + "," + $oV2.Status)
        $pvUrl = "$OrdenesUrl/reportes/productos"
        Check "productos vendidos con fecha mal escrita -> 400" ((Invoke-Api "GET" "${pvUrl}?desde=ayer" $null $token $null).Status -eq 400)
        Check "productos vendidos con el rango al reves -> 400" ((Invoke-Api "GET" "${pvUrl}?desde=2026-02-10&hasta=2026-02-01" $null $token $null).Status -eq 400)
        Check "productos vendidos de mas de 366 dias -> 400" ((Invoke-Api "GET" "${pvUrl}?desde=2025-01-01&hasta=2026-12-31" $null $token $null).Status -eq 400)
        $pv = Invoke-Api "GET" "${pvUrl}?desde=$hoyG&hasta=$hoyG" $null $token $null
        $mpv = @($pv.Data.productos | Where-Object { $_.producto_id -eq $pidV })
        Check "el ranking cuenta solo lo cobrado: 3 unidades y 6.000 (el pedido sin cobrar no cuenta)" (($pv.Status -eq 200) -and ($mpv.Count -eq 1) -and ([int]$mpv[0].cantidad -eq 3) -and ([int64]$mpv[0].total -eq 6000)) ("estado " + $pv.Status + " " + $pv.Text)
        Check "trae pedidos cobrados, unidades y total del rango" (([int]$pv.Data.ordenes -ge 1) -and ([int]$pv.Data.unidades -ge 3) -and ([int64]$pv.Data.total -ge 6000))
        Check "el ranking viene de mayor a menor cantidad" ((@($pv.Data.productos | ForEach-Object { [int]$_.cantidad }) -join ",") -eq ((@($pv.Data.productos | ForEach-Object { [int]$_.cantidad }) | Sort-Object -Descending) -join ","))
        Check "cancelar el pedido sin cobrar -> 200" ((Cambiar-Estado $tg ([int64]$oV2.Data.orden_id) "CANCELADA").Status -eq 200)
        $pv2 = Invoke-Api "GET" "${pvUrl}?desde=$hoyG&hasta=$hoyG" $null $token $null
        Check "cancelado tampoco cuenta (sigue en 3 unidades)" ([int](@($pv2.Data.productos | Where-Object { $_.producto_id -eq $pidV })[0].cantidad) -eq 3)
        $null = Cambiar-Estado $tg ([int64]$oV1.Data.orden_id) "ENTREGADA"
        $null = Invoke-Api "DELETE" "$ProductosUrl/productos/$pidV" $null $token $null
      }
      # --- ventas y turnos por cajero y por rango: el cajero solo ve lo suyo, el ADMIN todo ---
      $rvUrl = "$FacturacionUrl/reportes"
      Check "ventas por dia: el cajero no puede -> 403" ((Invoke-Api "GET" "$rvUrl/por-dia?desde=$hoyG&hasta=$hoyG" $null $tg $null).Status -eq 403)
      Check "resumen por rango: el cajero no puede -> 403" ((Invoke-Api "GET" "$rvUrl/resumen?desde=$hoyG&hasta=$hoyG" $null $tg $null).Status -eq 403)
      $pd = Invoke-Api "GET" "$rvUrl/por-dia?desde=$hoyG&hasta=$hoyG" $null $token $null
      Check "ventas por dia (ADMIN): un dia con las ventas de la prueba" (($pd.Status -eq 200) -and (@($pd.Data.dias).Count -eq 1) -and ([int64]@($pd.Data.dias)[0].ventas -ge 6000)) ("estado " + $pd.Status + " " + $pd.Text)
      Check "ventas por dia con el rango al reves -> 400" ((Invoke-Api "GET" "$rvUrl/por-dia?desde=2026-02-10&hasta=2026-02-01" $null $token $null).Status -eq 400)
      Check "ventas por dia de mas de 366 dias -> 400" ((Invoke-Api "GET" "$rvUrl/por-dia?desde=2025-01-01&hasta=2026-12-31" $null $token $null).Status -eq 400)
      $rg = Invoke-Api "GET" "$rvUrl/resumen?desde=$hoyG&hasta=$hoyG&usuario_id=$gId" $null $token $null
      Check "resumen del ADMIN filtrado por cajero trae las ventas de ese cajero" (($rg.Status -eq 200) -and ([int64]$rg.Data.subtotal -ge 6000) -and ([int]$rg.Data.facturas -ge 1)) ("estado " + $rg.Status + " " + $rg.Text)
      $rgOtro = Invoke-Api "GET" "$rvUrl/resumen?desde=$hoyG&hasta=$hoyG&usuario_id=999999999" $null $token $null
      Check "filtrado por un cajero sin ventas trae cero facturas" (($rgOtro.Status -eq 200) -and ([int]$rgOtro.Data.facturas -eq 0))
      Check "usuario_id mal escrito -> 400" ((Invoke-Api "GET" "$rvUrl/resumen?usuario_id=abc" $null $token $null).Status -eq 400)
      $mv = Invoke-Api "GET" "$rvUrl/mis-ventas?desde=$hoyG&hasta=$hoyG" $null $tg $null
      Check "mis ventas por rango: el cajero ve lo que cobro" (($mv.Status -eq 200) -and ([int64]$mv.Data.subtotal -ge 6000)) ("estado " + $mv.Status + " " + $mv.Text)
      $mvIntruso = Invoke-Api "GET" "$rvUrl/mis-ventas?desde=$hoyG&hasta=$hoyG&usuario_id=999999999" $null $tg $null
      Check "mis ventas ignora un usuario_id ajeno: sigue siendo lo suyo" (($mvIntruso.Status -eq 200) -and ([int64]$mvIntruso.Data.subtotal -eq [int64]$mv.Data.subtotal))
      Check "mis ventas de mas de 31 dias -> 400" ((Invoke-Api "GET" "$rvUrl/mis-ventas?desde=2020-01-01&hasta=$hoyG" $null $tg $null).Status -eq 400)
      Check "mis ventas con el rango al reves -> 400" ((Invoke-Api "GET" "$rvUrl/mis-ventas?desde=2026-02-10&hasta=2026-02-01" $null $tg $null).Status -eq 400)
      $mt = Invoke-Api "GET" "$TurnosUrl/turnos/mios?desde=$hoyG&hasta=$hoyG" $null $tg $null
      Check "mis turnos por rango: trae el turno de hoy y solo los suyos" (($mt.Status -eq 200) -and (@($mt.Data | Where-Object { [int64]$_.id -eq $turnoG }).Count -eq 1) -and (@($mt.Data | Where-Object { [int]$_.usuario_id -ne $gId }).Count -eq 0)) ("estado " + $mt.Status + " " + $mt.Text)
      Check "mis turnos de mas de 31 dias -> 400" ((Invoke-Api "GET" "$TurnosUrl/turnos/mios?desde=2020-01-01&hasta=$hoyG" $null $tg $null).Status -eq 400)
      Check "mis turnos ignora un usuario_id ajeno" ((@((Invoke-Api "GET" "$TurnosUrl/turnos/mios?desde=$hoyG&hasta=$hoyG&usuario_id=1" $null $tg $null).Data | Where-Object { [int]$_.usuario_id -ne $gId }).Count -eq 0))
      $tc = Invoke-Api "GET" "$TurnosUrl/turnos?desde=$hoyG&hasta=$hoyG&usuario_id=$gId" $null $token $null
      Check "el ADMIN lista los turnos de un cajero: solo los de el" (($tc.Status -eq 200) -and (@($tc.Data | Where-Object { [int64]$_.id -eq $turnoG }).Count -eq 1) -and (@($tc.Data | Where-Object { [int]$_.usuario_id -ne $gId }).Count -eq 0)) ("estado " + $tc.Status + " " + $tc.Text)
      Check "turnos con usuario_id mal escrito -> 400" ((Invoke-Api "GET" "$TurnosUrl/turnos?usuario_id=abc" $null $token $null).Status -eq 400)
      Check "el cajero no puede listar los turnos de todos -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos?desde=$hoyG&hasta=$hoyG" $null $tg $null).Status -eq 403)
      $ajeno = @((Invoke-Api "GET" "$TurnosUrl/turnos?desde=$hoyG&hasta=$hoyG" $null $token $null).Data | Where-Object { [int]$_.usuario_id -ne $gId } | Select-Object -First 1)
      if ($ajeno.Count -gt 0) {
        $idAjeno = [int64]$ajeno[0].id
        Check "el cajero no ve un turno de otro -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos/$idAjeno" $null $tg $null).Status -eq 403)
        Check "el cajero no ve los gastos de un turno de otro -> 403" ((Invoke-Api "GET" "$TurnosUrl/turnos/$idAjeno/gastos" $null $tg $null).Status -eq 403)
      }
      $cierreG = Invoke-Api "POST" "$TurnosUrl/turnos/$([int64]$abG.Data.turno.id)/cerrar" @{ conteo = @{}; incluye_base = $false; deja_en_caja = 0; datafono_total = 0 } $token $null
      Check "el ADMIN cierra el turno de prueba de gastos -> 200" ($cierreG.Status -eq 200) ("estado " + $cierreG.Status + " " + $cierreG.Text)
    }
  }
  if ($gId -gt 0) {
    Check "eliminar el cajero de prueba de gastos -> 200" ((Invoke-Api "DELETE" "$UsuariosUrl/usuarios/$gId" $null $token $null).Status -eq 200)
  }
}

Titulo "14d. Auditoria (quien hizo que y cuando)"
# El script lleva rato corriendo y cada token dura 15 minutos: se entra de nuevo como administrador
$reLogin = Invoke-Api "POST" "$UsuariosUrl/usuarios/login" @{ correo = $Correo; password = $Password } $null $null
if (($reLogin.Status -eq 200) -and $reLogin.Data.token) { $token = $reLogin.Data.token }
$audBase = Invoke-Api "GET" "$UsuariosUrl/auditoria?limite=1" $null $token $null
if (($audBase.Status -eq 0) -or ($audBase.Status -eq 404)) {
  Write-Host "  (no existe la ruta de auditoria en ${UsuariosUrl}: se omite esta parte. Aplica la migracion 020 y reconstruye usuarios y los demas servicios)" -ForegroundColor Yellow
} else {
  # Las anotaciones se mandan sin esperar la respuesta: se da un momento para que lleguen todas
  Start-Sleep -Milliseconds 2000
  $hoyAud = (Get-Date).ToString("yyyy-MM-dd")
  Check "ADMIN consulta la auditoria -> 200 (si da 500: falta aplicar la migracion 020)" (($audBase.Status -eq 200) -and ($null -ne $audBase.Data.total)) ("estado " + $audBase.Status + " " + $audBase.Text)
  Check "sin token no se ve la auditoria -> 401" ((Invoke-Api "GET" "$UsuariosUrl/auditoria" $null $null $null).Status -eq 401)
  if ($tcp) {
    $rCaj = Invoke-Api "GET" "$UsuariosUrl/auditoria" $null $tcp $null
    if ($rCaj.Status -eq 401) { Write-Host "  (omitido: la sesion del cajero de prueba ya vencio; el 403 de un cajero tambien lo cubre la seccion de usuarios)" -ForegroundColor Yellow }
    else { Check "un cajero no ve la auditoria -> 403" ($rCaj.Status -eq 403) ("estado " + $rCaj.Status) }
  }
  Check "el navegador no puede anotar (sin la clave interna) -> 403" ((Invoke-Api "POST" "$UsuariosUrl/auditoria" @{ servicio = "turnos"; accion = "PRUEBA_VERIFICAR" } $token $null).Status -eq 403)
  Check "la auditoria no se puede editar ni borrar: PATCH y DELETE no existen" (((Invoke-Api "PATCH" "$UsuariosUrl/auditoria/1" @{ detalle = "x" } $token $null $ClaveInterna).Status -eq 404) -and ((Invoke-Api "DELETE" "$UsuariosUrl/auditoria/1" $null $token $null $ClaveInterna).Status -eq 404))

  # Filtros mal escritos
  Check "fecha mal escrita -> 400" ((Invoke-Api "GET" "$UsuariosUrl/auditoria?desde=2026-13-45" $null $token $null).Status -eq 400)
  Check "limite de 500 -> 400" ((Invoke-Api "GET" "$UsuariosUrl/auditoria?limite=500" $null $token $null).Status -eq 400)
  Check "accion en minusculas -> 400" ((Invoke-Api "GET" "$UsuariosUrl/auditoria?accion=turno" $null $token $null).Status -eq 400)

  # Lo que hizo el propio script quedo anotado, con quien y cuando
  $esperadas = @(
    @{ accion = "SESION_INICIADA"; texto = "los inicios de sesion" },
    @{ accion = "USUARIO_CREADO"; texto = "el usuario de prueba que se creo" },
    @{ accion = "PRODUCTO_CREADO"; texto = "los productos de prueba" },
    @{ accion = "TURNO_ABIERTO"; texto = "los turnos abiertos" },
    @{ accion = "TURNO_CERRADO"; texto = "los turnos cerrados" },
    @{ accion = "PEDIDO_CANCELADO"; texto = "los pedidos cancelados" },
    @{ accion = "SOLICITUD_CREADA"; texto = "las solicitudes de anulacion o devolucion" },
    @{ accion = "SOLICITUD_APROBADA"; texto = "las solicitudes aprobadas" }
  )
  if ($script:gastosProbados) { $esperadas += @{ accion = "GASTO_REGISTRADO"; texto = "los gastos del turno" } }
  foreach ($e in $esperadas) {
    $r = Invoke-Api "GET" ("$UsuariosUrl/auditoria?accion=" + $e.accion + "&desde=$hoyAud&hasta=$hoyAud&limite=5") $null $token $null
    Check ("quedaron anotados " + $e.texto + " (" + $e.accion + ")") (($r.Status -eq 200) -and ([int]$r.Data.total -ge 1) -and ($r.Data.lista[0].usuario_nombre) -and ($r.Data.lista[0].servicio)) ("estado " + $r.Status + " total " + $r.Data.total)
  }

  # Cada fila trae quien, cuando y que; lo mas nuevo va primero
  $ult = Invoke-Api "GET" "$UsuariosUrl/auditoria?desde=$hoyAud&hasta=$hoyAud&limite=20" $null $token $null
  if ($ult.Status -eq 200 -and @($ult.Data.lista).Count -ge 2) {
    $ids = @($ult.Data.lista | ForEach-Object { [int64]$_.id })
    $orden = $true; for ($i = 1; $i -lt $ids.Count; $i++) { if ($ids[$i] -ge $ids[$i - 1]) { $orden = $false } }
    Check "la auditoria va de lo mas nuevo a lo mas viejo" $orden ($ids -join ",")
    Check "cada fila trae fecha, accion y servicio" ((@($ult.Data.lista | Where-Object { $_.fecha -and $_.accion -and $_.servicio }).Count -eq @($ult.Data.lista).Count))
    Check "ningun detalle trae undefined, NaN ni [object" ((@($ult.Data.lista | Where-Object { $_.detalle -match 'undefined|NaN|\[object' }).Count -eq 0)) (($ult.Data.lista | Where-Object { $_.detalle -match 'undefined|NaN|\[object' } | ForEach-Object { $_.detalle }) -join " | ")
  }

  # Paginas
  $p1 = Invoke-Api "GET" "$UsuariosUrl/auditoria?limite=2&pagina=1" $null $token $null
  $p2 = Invoke-Api "GET" "$UsuariosUrl/auditoria?limite=2&pagina=2" $null $token $null
  Check "paginas: la 1 y la 2 traen filas distintas y el total coincide" (($p1.Status -eq 200) -and ($p2.Status -eq 200) -and (@($p1.Data.lista).Count -eq 2) -and ($p1.Data.lista[0].id -ne $p2.Data.lista[0].id) -and ($p1.Data.total -eq $p2.Data.total) -and ([int]$p1.Data.paginas -eq [math]::Ceiling([int]$p1.Data.total / 2)))

  # La persona sale del token: no se puede inventar en el cuerpo (necesita la clave interna)
  if ($ClaveInterna) {
    $anot = Invoke-Api "POST" "$UsuariosUrl/auditoria" @{ servicio = "turnos"; accion = "PRUEBA_VERIFICAR"; detalle = "Prueba: la persona sale del token"; usuario_nombre = "Persona Inventada"; rol = "ADMIN" } $token $null $ClaveInterna
    Check "con la clave interna se puede anotar -> 201" ($anot.Status -eq 201) ("estado " + $anot.Status + " " + $anot.Text)
    $leer = Invoke-Api "GET" "$UsuariosUrl/auditoria?accion=PRUEBA_VERIFICAR&limite=1" $null $token $null
    Check "la persona anotada es la del token, no la del cuerpo" (($leer.Status -eq 200) -and ($leer.Data.lista[0].usuario_nombre -ne "Persona Inventada") -and ($leer.Data.lista[0].usuario_nombre)) ("nombre " + $leer.Data.lista[0].usuario_nombre)
    Check "accion con formato raro -> 400" ((Invoke-Api "POST" "$UsuariosUrl/auditoria" @{ servicio = "turnos"; accion = "x'; DROP TABLE auditoria;--" } $token $null $ClaveInterna).Status -eq 400)
    Check "servicio inventado -> 400" ((Invoke-Api "POST" "$UsuariosUrl/auditoria" @{ servicio = "otro"; accion = "PRUEBA_VERIFICAR" } $token $null $ClaveInterna).Status -eq 400)
  } else {
    Write-Host "  (omitido: anotar con la clave interna no se prueba sin INTERNAL_KEY; pasala con -ClaveInterna o agregala al .env)" -ForegroundColor Yellow
  }

  # Seguridad de la API: CORS por lista, cabeceras y errores sin detalles
  $ajeno = Invoke-Api "GET" "$UsuariosUrl/auditoria" $null $null $null $null @{ Origin = "http://sitio-malo.example" }
  $propio = Invoke-Api "GET" "$UsuariosUrl/auditoria" $null $null $null $null @{ Origin = "http://localhost:5173" }
  Check "origen ajeno: la API no devuelve permiso CORS" (-not (Tiene-Cabecera $ajeno.Headers "Access-Control-Allow-Origin"))
  Check "el frontend de desarrollo (localhost:5173) si tiene permiso CORS" (Tiene-Cabecera $propio.Headers "Access-Control-Allow-Origin") "si cambiaste CORS_ORIGENES en el .env, agrega tu origen"
  Check "la API no dice con que esta hecha (sin X-Powered-By) y trae X-Content-Type-Options" ((-not (Tiene-Cabecera $ajeno.Headers "X-Powered-By")) -and (Tiene-Cabecera $ajeno.Headers "X-Content-Type-Options"))
  # Se manda el cuerpo tal cual (sin pasar por Invoke-Api, que lo convertiria en un JSON valido)
  $malo = @{ Status = 0; Text = "" }
  try {
    $rm = Invoke-WebRequest -Uri "$UsuariosUrl/usuarios/login" -Method POST -Body "{esto no es json" -ContentType "application/json" -UseBasicParsing
    $malo.Status = [int]$rm.StatusCode; $malo.Text = $rm.Content
  } catch {
    if ($_.Exception.Response) { $malo.Status = [int]$_.Exception.Response.StatusCode; $malo.Text = $_.ErrorDetails.Message }
  }
  Check "un JSON mal escrito -> 400 en JSON, sin trazas del servidor" (($malo.Status -eq 400) -and ($malo.Text -match '"error"') -and ($malo.Text -notmatch 'node_modules|SyntaxError|\bat \w')) ("estado " + $malo.Status + " " + $malo.Text)
  $nada = Invoke-Api "GET" "$UsuariosUrl/ruta-que-no-existe" $null $token $null
  Check "una ruta que no existe -> 404 en JSON" (($nada.Status -eq 404) -and ($nada.Text -match 'Ruta no encontrada'))
}

Titulo "14. Coherencia de TODOS los datos (ordenes vs facturas)"
$ordenes = @((Invoke-Api "GET" "$OrdenesUrl/ordenes" $null $token $null).Data)
$facturas = @((Invoke-Api "GET" "$FacturacionUrl/facturas" $null $token $null).Data)
Write-Host "  Resumen de ordenes por estado:"
$ordenes | Group-Object estado, estado_pago | Sort-Object Name | ForEach-Object { Write-Host ("    " + $_.Name + "  ->  " + $_.Count) }
$idsFacturados = @($facturas | ForEach-Object { [int64]$_.orden_id })
$pagadasSinFactura = @($ordenes | Where-Object { ($_.estado_pago -eq "PAGADA") -and ($idsFacturados -notcontains [int64]$_.id) })
$idsPagados = @($ordenes | Where-Object { $_.estado_pago -eq "PAGADA" } | ForEach-Object { [int64]$_.id })
$facturasSinPago = @($facturas | Where-Object { $idsPagados -notcontains [int64]$_.orden_id })
$malSuma = @()
foreach ($fa in $facturas) {
  $suma = [decimal]0
  foreach ($pg in @($fa.pagos)) { $suma += [decimal]$pg.valor }
  if ([decimal]$fa.total -ne $suma) { $malSuma += $fa }
}
Check "no hay ordenes PAGADA sin factura" ($pagadasSinFactura.Count -eq 0) ("ids: " + (($pagadasSinFactura | ForEach-Object { $_.id }) -join ","))
Check "no hay facturas de ordenes que no esten PAGADA" ($facturasSinPago.Count -eq 0) ("ids de orden: " + (($facturasSinPago | ForEach-Object { $_.orden_id }) -join ","))
Check "en todas las facturas la suma de pagos = total" ($malSuma.Count -eq 0) ("facturas: " + (($malSuma | ForEach-Object { $_.codigo }) -join ","))
# Una cuenta abierta (paga_al_final) si puede estar entregada y por cobrar; las demas no
$entregadasSinPago = @($ordenes | Where-Object { ($_.estado -eq "ENTREGADA") -and ($_.estado_pago -ne "PAGADA") -and (-not [int]$_.paga_al_final) })
Check "no hay ordenes ENTREGADA sin pagar (salvo cuentas abiertas)" ($entregadasSinPago.Count -eq 0) ("ids: " + (($entregadasSinPago | ForEach-Object { $_.id }) -join ","))
$abiertas = @($ordenes | Where-Object { $_.mesa -and ($_.estado -ne "CANCELADA") -and (-not (($_.estado -eq "ENTREGADA") -and ($_.estado_pago -eq "PAGADA"))) })
$mesasDobles = @($abiertas | Group-Object mesa | Where-Object { $_.Count -gt 1 })
Check "ninguna mesa tiene dos ordenes abiertas" ($mesasDobles.Count -eq 0) ("mesas: " + (($mesasDobles | ForEach-Object { $_.Name }) -join ","))

# Si la prueba abrio un turno para el ADMIN, se cierra (las ventas de prueba se borran con -Limpiar)
if ($script:turnoPropio) {
  Resolver-Abiertos $token
  $cp = Invoke-Api "POST" "$TurnosUrl/turnos/cerrar" @{ conteo = @{}; incluye_base = $true; deja_en_caja = 0; datafono_total = 0; notas = "Turno de prueba (verificar_flujo)" } $token $null
  Check "se cerro el turno de prueba del ADMIN" ($cp.Status -eq 200) ("estado " + $cp.Status + " " + $cp.Text)
}

# ---------------------------------------------------------------------------
Titulo "RESULTADO"
Write-Host ("  Pasan: " + $script:pasan + "   Fallan: " + $script:fallan)
if ($script:fallan -eq 0) { Write-Host "  Todo correcto." -ForegroundColor Green } else { Write-Host "  Hay fallos: copia la salida completa y pasamela." -ForegroundColor Red }

# SQL para borrar lo que creo la prueba
$idsO = ($script:ordenesCreadas | Sort-Object -Unique) -join ","
$idsF = ($script:facturasCreadas | Sort-Object -Unique) -join ","
$keys = (($script:clavesUsadas | Sort-Object -Unique) | ForEach-Object { "'" + $_ + "'" }) -join ","
$idsT = ($script:turnosCreados | Sort-Object -Unique) -join ","
$sql = @()
$sql += "SET NAMES utf8mb4;"
if ($idsF) { $sql += "DELETE FROM facturacion.cambios WHERE factura_id IN ($idsF);" }
if ($idsO) { $sql += "DELETE FROM facturacion.cambios WHERE factura_id IN (SELECT id FROM facturacion.facturas WHERE orden_id IN ($idsO));" }
if ($idsF) { $sql += "DELETE FROM facturacion.solicitudes WHERE factura_id IN ($idsF);" }
if ($idsO) { $sql += "DELETE FROM facturacion.solicitudes WHERE factura_id IN (SELECT id FROM facturacion.facturas WHERE orden_id IN ($idsO));" }
if ($idsF) { $sql += "DELETE FROM facturacion.pagos WHERE factura_id IN ($idsF);" }
if ($idsF) { $sql += "DELETE FROM facturacion.facturas WHERE id IN ($idsF);" }
if ($idsO) { $sql += "DELETE FROM facturacion.facturas WHERE orden_id IN ($idsO);" }
if ($keys) { $sql += "DELETE FROM facturacion.idempotency_keys WHERE idempotency_key IN ($keys);" }
if ($idsO) { $sql += "DELETE FROM ordenes.detalle_orden WHERE orden_id IN ($idsO);" }
if ($idsO) { $sql += "DELETE FROM ordenes.ordenes WHERE id IN ($idsO);" }
if ($idsT) { $sql += "DELETE FROM turnos.turnos WHERE id IN ($idsT);" }
$sql += "DELETE FROM usuarios.intentos_login WHERE correo LIKE '%.sesion.prueba@perrones.local';"
# Lo que la prueba dejo anotado en la auditoria (la tabla es de solo agregar para la aplicacion; esto se hace a mano, en la base)
# Solo lineas con marca inequivoca de la prueba: las de los usuarios "Prueba ...", las del producto "ZZ prueba..." y las que llevan "verificar_flujo". Las acciones reales no se tocan.
$sql += "DELETE FROM usuarios.auditoria WHERE accion = 'PRUEBA_VERIFICAR' OR usuario_nombre LIKE 'Prueba%' OR usuario_nombre LIKE 'PruebaAdmin%' OR usuario_nombre LIKE 'PruebaMesero%' OR detalle LIKE '%verificar_flujo%' OR detalle LIKE '%ZZ prueba%' OR detalle LIKE '%prueba%@perrones.local%';"
if ($script:gastosProbados) {
  # Gastos fijos y categorias de prueba (nombre "ZZ Prueba ..."); los gastos de los turnos se van con su turno
  $sql += "DELETE FROM turnos.gastos_fijos WHERE nombre LIKE 'ZZ Prueba%';"
  $sql += "DELETE FROM turnos.gastos WHERE categoria_id IN (SELECT id FROM turnos.categorias_gasto WHERE nombre LIKE 'ZZ Prueba%');"
  $sql += "DELETE FROM turnos.categorias_gasto WHERE nombre LIKE 'ZZ Prueba%';"
}
if ($script:inventarioProbado) {
  # Insumos de prueba del inventario (nombre "ZZ Prueba ...") con todo lo que cuelga de ellos
  # Gastos que dejaron las compras de prueba (el motivo lleva el nombre del insumo); los de un turno se van con su turno
  $sql += "DELETE FROM turnos.gastos WHERE motivo LIKE 'Compra de inventario:%ZZ Prueba%';"
  $sql += "DELETE FROM inventario.consumos WHERE referencia IN (SELECT referencia FROM inventario.movimientos WHERE referencia IS NOT NULL AND insumo_id IN (SELECT id FROM inventario.insumos WHERE nombre LIKE 'ZZ Prueba%'));"
  $sql += "DELETE FROM inventario.recetas WHERE insumo_id IN (SELECT id FROM inventario.insumos WHERE nombre LIKE 'ZZ Prueba%');"
  $sql += "DELETE FROM inventario.movimientos WHERE insumo_id IN (SELECT id FROM inventario.insumos WHERE nombre LIKE 'ZZ Prueba%');"
  $sql += "DELETE FROM inventario.producciones WHERE insumo_origen_id IN (SELECT id FROM inventario.insumos WHERE nombre LIKE 'ZZ Prueba%') OR insumo_resultado_id IN (SELECT id FROM inventario.insumos WHERE nombre LIKE 'ZZ Prueba%');"
  $sql += "DELETE FROM inventario.insumos WHERE nombre LIKE 'ZZ Prueba%';"
}
$rutaSql = Join-Path $PSScriptRoot "limpiar_pruebas.sql"
[System.IO.File]::WriteAllLines($rutaSql, $sql, (New-Object System.Text.UTF8Encoding($false)))
Write-Host ""
Write-Host ("  La prueba creo " + $script:ordenesCreadas.Count + " ordenes y " + $script:facturasCreadas.Count + " facturas de prueba (ids de orden: " + $idsO + ").")
Write-Host ("  SQL para borrarlas guardado en: " + $rutaSql)

if ($Limpiar) {
  Write-Host "  Borrando los datos de prueba..." -ForegroundColor Cyan
  docker cp $rutaSql "${ContenedorDb}:/tmp/limpiar_pruebas.sql"
  docker exec $ContenedorDb sh -c "mysql -uroot < /tmp/limpiar_pruebas.sql"
  if ($LASTEXITCODE -eq 0) { Write-Host "  Datos de prueba borrados." -ForegroundColor Green } else { Write-Host "  No se pudo borrar, usa los comandos de abajo." -ForegroundColor Red }
} else {
  Write-Host "  Para borrarlas ahora mismo:"
  Write-Host ("    docker cp scripts\limpiar_pruebas.sql ${ContenedorDb}:/tmp/limpiar_pruebas.sql")
  Write-Host ("    docker exec $ContenedorDb sh -c ""mysql -uroot < /tmp/limpiar_pruebas.sql""")
  Write-Host "  (o vuelve a correr el script con -Limpiar)"
}
if ($script:fallan -gt 0) { exit 1 }
