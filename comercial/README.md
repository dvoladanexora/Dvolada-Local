# Piloto de operación compartida · Dvolada Local

Este candidato es **distinto de la demo**. No la reemplaza, no importa datos de `localStorage` y no se desplegó a producción. El entorno comercial publicado es solo Pruebas y usa una D1 de QA independiente. Solo usar registros ficticios hasta aprobar los pasos de salida.

## Qué está disponible

- **Administración:** configura el menú, agrega empleados de Caja o Cocina, entrega activaciones que vencen en 24 horas, invalida accesos, ve arqueos y cobros. El código permanente es aleatorio y se entrega solo una vez al activarse. Si se pierde, el administrador emite otra activación para el empleado.
- **Caja:** registra pedidos de hasta 20 productos distintos en una sola comanda, con cantidades y destino, cancela solo antes de preparación, abre turno, anota cobros externos en efectivo, tarjeta, transferencia o mixto, registra egresos con motivo y cierra por total o por billetes. No procesa pagos. Caja imprime sus propios recibos y cierres en 58/80 mm; Administración puede reimprimir los del negocio. Son comprobantes internos, no facturas fiscales. El cierre exige que no haya pedidos sin resolver y que el efectivo esperado no haya cambiado.
- **Cocina:** recibe comandas al actualizar y cambia pendiente → preparando → listo; no recibe precios ni acceso a caja, contabilidad o empleados.
- D1 guarda el turno, pedidos, recibos y auditoría del empleado en el servidor; dos dispositivos en el mismo negocio consultan el mismo estado. No puede cobrarse dos veces el mismo pedido. Una cuenta bloqueada pierde su sesión y su acceso.
- Este piloto no trae aún sincronización sin internet, pagos parciales ni impresora fiscal. Esas funciones de la demo todavía deben migrarse a este servidor, no se deben anunciar como parte de este piloto. La caja de pruebas no está preparada para operación comercial.

## Alta de una instalación ficticia

1. Un Worker y una **D1 exclusiva** por negocio. `LOCAL_DB` se asigna a esa D1 y `LOCAL_INSTALLATION` al identificador exacto del negocio. El Worker rechaza una D1 con otro identificador. No reutilizar la D1 de la demo o de otro cliente. Provisionar `LOCAL_LOGIN_LIMIT` y mantener el acceso de QA separado. Si aún no están configurados esos recursos, no hay acceso.
2. Aplicar `schema.sql` (versión 3) a la D1 vacía. La versión anterior se probó solo en una nube desechable; no se migra ni se restaura sobre una base existente. Consultar la [guía D1](https://developers.cloudflare.com/d1/). `node comercial/provision.mjs identificador "Nombre ficticio" adminnex` escribe archivos temporales protegidos: `initial.sql` con solo el hash y `activation.txt` con el código inicial de un uso. Validar a qué base se aplicará el SQL antes de ejecutarlo. Entregar el código solo al administrador verificado y guardar su contraseña en el gestor del negocio, no en el chat, el repositorio o el historial de despliegue. Cualquier recuperación del administrador requiere intervención del operador autorizado; no hay contraseña universal.
3. `node comercial/build.mjs` genera `comercial/worker.generated.mjs`. Probar cuentas independientes y los roles antes de entregar una URL.

## Antes de vender

La [rama de respaldos cifrados](../RESPALDOS.md) está probada con el formato de la demo. **No respalda esta D1 comercial.** Para este piloto se necesita una política de recuperación D1: ejecutar una prueba documentada con datos ficticios que recupere caja y recibos en una base aislada, comprobar consistencia y registrar tiempos. No restaurar sobre un negocio activo sin autorización verificada, respaldo previo y ventana de mantenimiento. También falta validar físicamente impresión, preparar bloqueo/fallos de conexión y migrar los módulos de la demo. Para la restauración en la nube del formato anterior, el titular tiene que [activar R2 en Cloudflare](https://developers.cloudflare.com/r2/get-started/) si la cuenta aún no lo tiene.

## Pruebas locales

`node comercial/build.mjs`, luego `node comercial/test.cjs` con Miniflare, Playwright y Chromium (`MINIFLARE_PATH`, `SIAC_QA_PLAYWRIGHT_PATH`, `CHROMIUM_PATH`). El test usa dos D1 sintéticas, ejecuta el flujo de caja y cocina, y valida el acceso y la activación en Chromium móvil.


## Validación temporal en Cloudflare · 2026-12-11

- En un Worker y una D1 nuevos de QA, entraron administración, caja y cocina con cuentas distintas. Se envió un pedido, Cocina marcó listo sin ver precios y Caja registró un solo recibo de L120 y cerró con L220.
- En la D1 desechable se guardó un punto de recuperación, se simuló la pérdida del recibo y [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) recuperó el recibo y el cierre. No es una prueba de recuperación en otra cuenta ni de una copia independiente en R2. Se eliminaron el Worker y la D1 de QA al finalizar. La demo publicada no se modificó.
- Cloudflare rechazó la prueba en R2 porque la función aún no está activada en la cuenta. Los respaldos cifrados del formato de la demo solo se validaron en local; no activar facturación automáticamente.

## Validación de caja e impresión (esquema 2)

- Con Worker y D1 temporales reales: pago mixto L120, egreso L50 registrado una sola vez y cierre L1,500 por tres billetes de L500. Una revisión vieja no pudo cerrar caja.
- Trabajo de impresión con Work: formatos 58 y 80 mm, longitud de papel calculada según el contenido y controles del lado servidor. Chromium generó PDF desde las rutas de recibo y cierre, y mostró solo comprobantes del cajero correspondiente, salvo Administración.
- Falta imprimir físicamente con el modelo de impresora del cliente. La copia cifrada independiente de la base comercial no se ha validado en R2 de Cloudflare; no confundir con el respaldo del formato de la demo o con Time Travel de D1.

## Pedidos de varios productos

La comanda se guarda completa, con nombres y precios vigentes al enviarla. Si cambia el total del menú o un producto ya no está disponible, se pide revisar el carrito antes de enviarlo. Cocina recibe el detalle sin precios y el recibo identifica cada renglón. Reenviar la misma solicitud no crea una comanda adicional.

### Historial de pedidos en Cocina

Cocina conserva las acciones existentes y agrupa las comandas activas en Pendientes, Preparando y Listos (en columnas a lo ancho o apiladas en pantalla angosta). Tocar la tarjeta activa o elegir Ver pedido abre el detalle en grande, sin cambiar el estado ni consultar el servidor; en móvil ocupa toda la pantalla. Debajo aparecen los pedidos finalizados (cobrados) o cancelados. Se puede consultar cualquiera de los 7 últimos turnos registrados, abiertos o cerrados, en páginas de 20. Los pedidos listos pendientes de cobro siguen visibles en las comandas activas. Las líneas del ticket se consultan solo al abrirlo y nunca incluyen precios, montos ni formas de pago. El historial no tiene sondeos automáticos; se puede actualizar manualmente.

### Mesas (Administración y Caja)

Para instalaciones con D1 existente, aplicar `migrations/001-restaurant-tables.sql`
al D1 de la instalación **antes** de habilitar el código. La migración se puede
repetir, agrega dos tablas y un índice, no reescribe los pedidos ni cambia los
datos de sesión o el identificador de instalación. Para instalaciones nuevas,
`schema.sql` ya incluye lo mismo. No carga mesas de muestra ni importa datos
del Demo.

Administración puede configurar nombre, salón, asientos (1–16) y estado.
El programa no deja editar o desactivar una mesa con pedidos abiertos.
Caja y Administración pueden abrir Mesas, ver la ocupación derivada de los
pedidos activos del turno y elegir «Tomar pedido». También se mantiene el texto
libre de destino y el comportamiento existente de «Para llevar».
Cocina recibe solo los datos de pedido permitidos; la mesa aparece como el
texto de destino de siempre. Cobrar o cancelar el último pedido libera la
mesa. No se guardan clientes, reservas ni croquis; no hay actualización
periódica, solo mediante navegación y el botón «Actualizar mesas».

### Reservas y croquis de Mesas

Aplicar también `migrations/002-table-reservations-and-layout.sql` al D1
de la instalación antes de habilitar esta segunda parte (primero la 001). Las
dos migraciones son aditivas y repetibles, sin cargar los datos o imágenes del
Demo. Una instalación nueva puede usar `schema.sql` actualizado.

- **Caja y Administración:** abrir una tarjeta y pulsar **Ver reservas**.
  Usar una referencia corta, sin teléfonos ni datos sensibles. Las horas son
  las locales del dispositivo; usar la misma zona horaria en todas las cajas.
  Duración de 15 minutos a 8 horas, hasta 90 días, y sin exceder los asientos
  configurados. La reserva se registra solo si la mesa no tiene una reserva
  solapada. Para una mesa reservada ahora, se debe confirmar que la comanda es
  para esa reserva. El personal puede marcarla atendida o cancelarla.
- **Administración:** en cada salón, **Ver croquis**. La imagen local (PNG,
  JPG, WebP, hasta 4 MB) se convierte a PNG de tamaño reducido y se guarda en
  el D1 del restaurante. Se aceptan hasta 12 fondos simultáneos. Ubicar las
  mesas con clic o editar los porcentajes usando el teclado. Solo se guardan
  al pulsar el botón. Si otra persona editó antes, actualizar y volver a
  intentarlo. Caja puede consultar el croquis, no editarlo.
- Los dibujos son una vista complementaria: la cuadrícula y las comandas
  anteriores siguen disponibles, y Cocina sigue sin ver reservas. Los pedidos
  y recibos conservan el destino escrito en el momento de crearse.

### Inventario, lotes y recetas

Para un D1 existente, después de las migraciones 001/002 y **antes** de activar
este código, aplicar `migrations/003-inventory-recipes.sql`. Agrega tablas,
índices y triggers; no importa datos del Demo ni altera ventas, turnos,
recibos o reservas previas. No crea ingredientes, lotes ni recetas de ejemplo.

- Admin: **Inventario** → crear ingrediente con unidad base (kg, litros o
  unidades), configurar el mínimo y registrar un lote con cantidad, costo
  total y vencimiento opcional. El costo es en lempiras y la cantidad admite
  hasta tres decimales. El día de vencimiento incluye todo ese día en Honduras.
- Admin: **Menú** → **Receta de…**. Las cantidades corresponden a una porción.
  La receta se guarda de forma atómica y no pisa una edición concurrente.
  Un producto sin receta conserva el comportamiento anterior.
- Cuando Caja envía una comanda, se reservan insumos vigentes de forma atómica
  con el pedido; una reserva no es un descuento en lote. Si Cocina pulsa
  **Preparar pedido**, se descuenta de los lotes con primer vencimiento
  (sin vencimiento al final), y se conserva el costo proporcional de cada
  lote usado. Cancelar antes de preparar libera la reserva. Si venció un lote
  mientras el pedido esperaba y ya no alcanza el stock, la preparación no
  avanza hasta reponer insumos o cancelar el pedido.
- No se permiten cantidades negativas ni reservar por encima del stock. El
  historial de costos de preparación está en `inventory_consumption` y
  todavía no se suma al informe de Contabilidad. Los pedidos anteriores a la
  migración no reciben reservas estimadas. El límite es 120 ingredientes, 16
  componentes por plato y 40 lotes vigentes por ingrediente.

### Mermas (opcional, requiere Inventario)

Aplicar `migrations/004-inventory-waste.sql` después de 003 y antes de
activar este código. No toca caja ni cambia los pedidos existentes.
En **Inventario → Lotes del ingrediente → Registrar merma del lote**,
Administración confirma cantidad, motivo y detalle. Se registra quién y
cuándo descontó el lote y su costo proporcional, sin registrar un egreso
de caja. La operación no resta cantidades ya reservadas a pedidos. Solo
podés elegir **Vencido** después de la fecha de vencimiento del lote. Cada
registro queda en **Ver mermas del lote** y no se modifica ni borra desde
la interfaz. Si tenés demasiados lotes viejos sin saldo corregido, primero
registrá su merma: máximo 40 vigentes y 200 con saldo por ingrediente.

### Abonos y división por personas

Aplicar `migrations/005-partial-payments.sql` antes de habilitar el Worker.
Agrega un registro de pagos por pedido y una vista que combina comprobantes
anteriores y nuevos sin reclasificarlos ni modificar sus identificadores.

- En Caja, después de que el pedido figure **Listo**, elegir **Todo el
  saldo**, **Pago parcial** o **Dividir saldo por personas**. La división
  reparte los centavos sobrantes entre las primeras partes. Confirmá
  únicamente después de recibir cada pago. Efectivo, tarjeta, transferencia
  y mixto son medios registrados; el programa no procesa la transacción.
- Cada pago genera su propio comprobante, accesible en 58/80 mm. Los abonos
  muestran el saldo antes y después; el primer y único pago total conserva
  el recibo detallado. Los comprobantes no son facturas fiscales.
- Un abono no marca un pedido como cobrado ni libera la mesa. Al completar
  el saldo, el pedido queda cobrado y deja la lista activa, no se registra
  como «entregado». El cierre incluye los pagos registrados, pero sigue
  bloqueado mientras haya pedidos abiertos o sin liquidar en el turno.
- Se pueden registrar hasta 99 abonos antes de la liquidación. Si dos cajas
  intentan cobrar el mismo saldo, solo se acepta la primera confirmación;
  la otra debe actualizar el pedido y revisar el comprobante antes de
  registrar otro pago. Si falta conexión, no cobrar físicamente de nuevo:
  revisar Comprobantes y reintentar el mismo registro si corresponde.
- La división es por importe dentro de un pedido, no por artículos ni por
  varias comandas combinadas. La sugerencia de partes restantes se conserva
  en la sesión de la caja y se descarta si cambió el saldo en otra caja.

**Reversión:** si ya existe algún registro en `order_payments`, no volver a
un Worker que consulte únicamente `receipts`: dejaría fuera dinero legítimo
del arqueo. Para un incidente, detener nuevos cobros y conservar un Worker
que lea la vista unificada hasta conciliar y preparar la corrección.

El nuevo flujo queda apagado por defecto. Activarlo para la instalación con
`LOCAL_PARTIAL_PAYMENTS="1"` una vez preparada la migración. Quitar esa
variable o cambiarla a otro valor pausa únicamente los nuevos pagos por
partes: saldos, comprobantes y totales siguen visibles; un pedido que ya
tiene abonos se debe liquidar cuando se reactive el flujo. Caja puede seguir
registrando pagos únicos en pedidos sin abonos. Reintentar el mismo
identificador de un pago aceptado devuelve su comprobante aun en pausa.
### Contabilidad · administración

La migración `006-accounting-report-dates.sql` agrega solo índices; aplicarla antes de poner el Worker con Contabilidad. El panel no registra ni modifica operaciones. Cambia el rango (máximo 31 días de Honduras) para revisar importes registrados por efectivo, tarjeta o transferencia, egresos registrados por categoría, insumos utilizados en cocina y mermas registradas. Un pago mixto se reparte entre métodos y entra una vez en el total. Consumo y mermas no son egresos adicionales y no se restan para inferir utilidades. El resumen CSV contiene totales, no datos de clientes ni transacciones individuales.

El costo por plato es una estimación actual de ingredientes del siguiente lote vigente por ingrediente, no costo histórico. Si un lote no alcanza una porción, no tiene costo registrado o falta la receta, no se presenta costo/margen completo. No incluye mano de obra, costos indirectos, impuestos, conciliación bancaria, cuentas por cobrar o pagos a proveedores que nunca se registraron como un egreso. Períodos demasiado densos se rechazan con instrucciones para reducir el rango; no se presentan totales truncados.

### Compras y lista por recetas

Aplicá `007-purchases.sql` antes del Worker con Compras. La migración es aditiva y no
reinterpreta los lotes existentes. Solo administración puede configurar una presentación
por ingrediente, registrar compras y calcular la lista. Para proteger compras en curso,
cada edición exige la revisión que se mostraba al operador; si cambió el precio o el
contenido, debe revisar la entrada antes de reintentar. El historial conserva el precio
configurado y el importe efectivamente pagado, sin que una edición cambie entradas
anteriores. Registrar genera un lote con su cantidad, vencimiento y costo total; los
reintentos del mismo registro no crean otro lote. Esto no es un egreso de Caja: registrá
el gasto por separado si corresponde, sin descontarlo automáticamente desde Compras.

El costo de la lista es estimado con el precio de la presentación. Se suman primero todos
los platos por ingrediente y luego se redondea hacia arriba a paquetes completos. Con
«descontar existencias», solo se usa saldo vigente y sin reservas del turno abierto.
Calcular/exportar no altera existencias, reservas ni caja. Las recetas o presentaciones
faltantes se indican y no se muestra un total general incompleto. Si el stock cubre todo
el ingrediente, esa fila no necesita compra. Conteos de paquetes enteros. El formato
de la presentación admite unidades, kg, lb (en ingredientes de base kg) y litros.
La conversión usa exactamente 1 lb = 0,45359237 kg para decidir cuántos paquetes hacen
falta. El total de peso de una compra se convierte una sola vez y se redondea hacia abajo
al gramo; por ejemplo, 100 paquetes de 1 lb registran 45,359 kg, sin acreditar stock que
no existe. Inventario, merma y costos operativos usan el lote real, no el precio estimado.
El panel lista hasta las 3.000 compras más recientes sin eliminar entradas anteriores.
