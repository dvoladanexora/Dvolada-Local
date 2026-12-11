# Respaldos cifrados de Dvolada Local (candidato de pruebas)

Desde **Respaldos → Crear copia y activar respaldo automático** se activa el respaldo para el navegador de caja. Con la aplicación abierta y conexión, revisa si hay cambios locales cada 30 segundos y espera al menos un minuto desde que los detecta. Solo sube datos que cambiaron. El botón manual es útil antes de cerrar caja o apagar el equipo: esperá la confirmación. Si cambió la copia desde otra PC, no la reemplaza silenciosamente.

Para restaurar: iniciá sesión en el equipo nuevo, abrí **Respaldos**, seleccioná la versión y confirmá. La aplicación guarda primero una copia de seguridad de lo que hay en ese navegador y cancela el reemplazo si se modificó durante la operación. Las últimas 15 versiones accesibles comparten el cupo con esas copias de seguridad, sin expulsar la versión principal. La recuperación no combina ventas de dos equipos: verificar el saldo de caja y el último recibo tras restaurar.

## Preparación de un entorno aislado

- Construir con `node build.mjs` y usar `worker.generated.mjs`. Mantener la D1 de cuentas y el limitador de inicio de sesión del entorno correspondiente.
- Para habilitar la función, configurar `BACKUP_BUCKET` (R2 privado), `BACKUP_INSTALLATION` (identificador estable, único, 3–64 caracteres alfanuméricos en minúscula o guion), `BACKUP_LIMIT` (limitador independiente para escritura, por ejemplo 10/min) y el secreto `BACKUP_KEY_HEX` (32 bytes aleatorios codificados en 64 caracteres hexadecimales en minúscula). No guardar la llave en Git, registros, tickets ni chats. No abrir el bucket por URL.
- Preparar un bucket y una llave exclusivos para cada instalación. El código actual está pensado para **una instalación y una cuenta administradora** por Worker, no es un servidor multiempresa. No reutilizar sus sesiones, su llave ni sus buckets con clientes diferentes. Si se pierde o se rota la llave sin migración, las versiones anteriores no se podrán descifrar. Custodiar una copia en un gestor de secretos y probar acceso de recuperación por la vía autorizada.
- Las copias se cifran en el Worker antes de escribir en R2 (AES-256-GCM, nonce aleatorio, etiqueta y alcance de instalación). Se transmiten sobre HTTPS. No es cifrado de extremo a extremo. El diseño no protege de que un operador autorizado en el navegador acceda a la contabilidad local. Los límites son 6 MiB por copia y 15 versiones visibles; una escritura interrumpida podría dejar objetos cifrados huérfanos, que deben limpiarse solo luego de comprobar que no los referencia el manifiesto.
- Antes del primer cliente: validar despliegue y recuperación en Cloudflare con datos ficticios, monitorear última copia y errores sin incluir datos operativos, simular un cambio real de equipo y probar periféricos. Para varios empleados y dispositivos, implementar cuentas individuales, permisos del lado servidor y almacenamiento/sincronización comercial con auditoría. El respaldo no reemplaza esos controles.

## Validación local

`node build.mjs` y `node tests/respaldos-browser.cjs` con las rutas de Miniflare, Chromium y Playwright indicadas por las pruebas (`MINIFLARE_PATH`, `CHROMIUM_PATH`, `SIAC_QA_PLAYWRIGHT_PATH`). Los fixtures son sintéticos. El contrato de escritura condicional se apoya en [Cloudflare R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/).
