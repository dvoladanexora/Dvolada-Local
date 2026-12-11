# Piloto de operación compartida · Dvolada Local

Este candidato es **distinto de la demo**. No la reemplaza, no importa datos de `localStorage` y no se desplegó a producción. El entorno de prueba en la nube fue retirado. Solo usar registros ficticios hasta aprobar los pasos de salida.

## Qué está disponible

- **Administración:** configura el menú, agrega empleados de Caja o Cocina, entrega activaciones que vencen en 24 horas, invalida accesos, ve arqueos y cobros. El código permanente es aleatorio y se entrega solo una vez al activarse. Si se pierde, el administrador emite otra activación para el empleado.
- **Caja:** registra pedidos de un producto con cantidad y destino, cancela solo antes de preparación, abre turno, anota cobros externos en efectivo, tarjeta o transferencia y cierra por total. No procesa pagos. El cierre exige que no haya pedidos sin resolver y que el efectivo esperado no haya cambiado.
- **Cocina:** recibe comandas al actualizar y cambia pendiente → preparando → listo; no recibe precios ni acceso a caja, contabilidad o empleados.
- D1 guarda el turno, pedidos, recibos y auditoría del empleado en el servidor; dos dispositivos en el mismo negocio consultan el mismo estado. No puede cobrarse dos veces el mismo pedido. Una cuenta bloqueada pierde su sesión y su acceso.
- Este piloto no trae aún sincronización sin internet, pagos mixtos/parciales, varios platos por pedido, impresora fiscal, egresos o conteo por billetes. Esas funciones de la demo todavía deben migrarse a este servidor, no se deben anunciar como parte de este piloto. La caja de pruebas no está preparada para operación comercial.

## Alta de una instalación ficticia

1. Un Worker y una **D1 exclusiva** por negocio. `LOCAL_DB` se asigna a esa D1 y `LOCAL_INSTALLATION` al identificador exacto del negocio. El Worker rechaza una D1 con otro identificador. No reutilizar la D1 de la demo o de otro cliente. Provisionar `LOCAL_LOGIN_LIMIT` y mantener el acceso de QA separado. Si aún no están configurados esos recursos, no hay acceso.
2. Aplicar `schema.sql` a la D1 vacía ([guía D1](https://developers.cloudflare.com/d1/)). `node comercial/provision.mjs identificador "Nombre ficticio" adminnex` escribe archivos temporales protegidos: `initial.sql` con solo el hash y `activation.txt` con el código inicial de un uso. Validar a qué base se aplicará el SQL antes de ejecutarlo. Entregar el código solo al administrador verificado y guardar su contraseña en el gestor del negocio, no en el chat, el repositorio o el historial de despliegue. Cualquier recuperación del administrador requiere intervención del operador autorizado; no hay contraseña universal.
3. `node comercial/build.mjs` genera `comercial/worker.generated.mjs`. Probar cuentas independientes y los roles antes de entregar una URL.

## Antes de vender

La [rama de respaldos cifrados](../RESPALDOS.md) está probada con el formato de la demo. **No respalda esta D1 comercial.** Para este piloto se necesita una política de recuperación D1: ejecutar una prueba documentada con datos ficticios que recupere caja y recibos en una base aislada, comprobar consistencia y registrar tiempos. No restaurar sobre un negocio activo sin autorización verificada, respaldo previo y ventana de mantenimiento. También falta validar físicamente impresión, preparar bloqueo/fallos de conexión y migrar los módulos de la demo. Para la restauración en la nube del formato anterior, el titular tiene que [activar R2 en Cloudflare](https://developers.cloudflare.com/r2/get-started/) si la cuenta aún no lo tiene.

## Pruebas locales

`node comercial/build.mjs`, luego `node comercial/test.cjs` con Miniflare, Playwright y Chromium (`MINIFLARE_PATH`, `SIAC_QA_PLAYWRIGHT_PATH`, `CHROMIUM_PATH`). El test usa dos D1 sintéticas, ejecuta el flujo de caja y cocina, y valida el acceso y la activación en Chromium móvil.


## Validación temporal en Cloudflare · 2026-12-11

- En un Worker y una D1 nuevos de QA, entraron administración, caja y cocina con cuentas distintas. Se envió un pedido, Cocina marcó listo sin ver precios y Caja registró un solo recibo de L120 y cerró con L220.
- En la D1 desechable se guardó un punto de recuperación, se simuló la pérdida del recibo y [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) recuperó el recibo y el cierre. No es una prueba de recuperación en otra cuenta ni de una copia independiente en R2. Se eliminaron el Worker y la D1 de QA al finalizar. La demo publicada no se modificó.
- Cloudflare rechazó la prueba en R2 porque la función aún no está activada en la cuenta. Los respaldos cifrados del formato de la demo solo se validaron en local; no activar facturación automáticamente.
