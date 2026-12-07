# Validación de Facturapi en su sandbox real

Validación del 17-11-2026, hora de México. **Emisión en Test comprobada; producción y CSD por emisor pendientes.**

Se utilizó la API HTTPS real de Facturapi con la llave de organización Test configurada en el backend. Las respuestas de estas ejecuciones no fueron sustituidas por simuladores. El proceso creó dos bases MySQL aisladas y datos sintéticos; no registró cobros ni reembolsos reales. No se activaron las banderas de producción.

## Resultado observado

Se crearon **seis comprobantes en Test**, con UUID, XML y PDF descargados. El módulo cotejó el XML con la solicitud, guardó los archivos cifrados y comprobó su hash al descargarlos. La comprobación del PDF verifica su descarga y encabezado, no una revisión visual o contable de su representación.

| Caso | Tipo | Total MXN | UUID |
|---|---|---:|---|
| Comisión de Comercio Fácil al proveedor, PUE | I | 2.32 | `86a7d43b-0d75-4707-a589-012ffb40200d` |
| Venta sintética, PUE | I | 118.32 | `e730ee01-8d17-4a73-bca2-e7559869bf7a` |
| Venta sintética, PPD y forma 99 | I | 118.32 | `8af017a8-c4c0-4c5b-87eb-6f04a7bb1bb6` |
| Primera parcialidad de 59.16 | P | 0.00 | `3b0301d7-4999-4645-a001-04adcd002b2d` |
| Segunda parcialidad de 59.16 | P | 0.00 | `64e2ed89-a8bd-4101-b701-6f0d93279555` |
| Devolución total con relación 01 | E | 118.32 | `c91e0767-4a60-494f-9370-603419f92108` |

Los dos REP liquidaron exactamente 118.32 en el libro de cobros de prueba. El Total del CFDI P es cero; su monto recibido es 59.16 en cada parcialidad. El egreso se emitió y posteriormente se canceló para comprobar ese flujo.

También se verificó:

- Repetir la solicitud local y recuperar archivos conserva UUID y no genera otro POST de creación.
- Buscar por `external_id` recupera el comprobante emitido.
- En ambos escenarios, repetir deliberadamente la misma `idempotency_key` contra Facturapi produjo HTTP 409 con `idempotency_key_in_use`; la consulta posterior encontró un solo recurso para ese ID externo.
- La API reportó el egreso como cancelado y el módulo conservó el estado `cancelada` después de consultarlo nuevamente.
- Los demás comprobantes permanecieron en `prueba`; `validacion_sat` siguió siendo `false`.

El conflicto HTTP 409 es el resultado esperado de esta comprobación de idempotencia, conforme a la [documentación de Facturapi](https://docs.facturapi.io/docs/getting-started/idempotency/).

## Hallazgo: acuse de cancelación ajeno

La descarga de acuse en Test devolvió un XML con RFC `MFI140321SP7`, fecha de 2018, UUID `CF5138A2-5395-4F05-949A-0F602D092E90` y `EstatusUUID` 205. Estos datos no corresponden al emisor ni al egreso de esta prueba. **No se aceptó ese archivo como acuse del comprobante cancelado.** El resultado observado no demuestra que el proveedor siempre devuelva ese mismo ejemplo en Test.

Se corrigió el módulo para cotejar RFC y UUID antes de archivar un acuse y nuevamente al descargarlo. Un XML ajeno, incompleto o con DTD/entidades se rechaza con `PAC_RECEIPT_MISMATCH`. El estado de cancelación continúa obteniéndose de la consulta de la factura; la falta de un acuse correcto queda registrada como pendiente.

El archivo que se había archivado durante la primera ejecución anterior a la corrección se conservó en cuarentena con su hash y auditoría, exclusivamente en la base aislada de prueba. Tras la corrección se volvió a consultar el mismo comprobante y se comprobó el rechazo del acuse, sin emitir otro CFDI.

La validación de un acuse individual correcto, de su firma y de la cancelación ante el SAT queda pendiente. Facturapi también aclara que el [acuse de la solicitud no acredita por sí solo la cancelación](https://docs.facturapi.io/api/).

## Evidencia y reproducción

La evidencia privada está excluida de Git:

- `.audit/facturacion/sandbox-real/comision-53aab699b130/estado.json`: escenario de comisión aprobado.
- `.audit/facturacion/sandbox-real/mercancia-f6241ba3011d/estado.json`: emisiones aprobadas y limitación del acuse identificada.
- En cada directorio: solicitudes y respuestas HTTP sin headers de autorización, XML/PDF, detalles del módulo y datos para reanudar la consulta. En mercancía también se conserva la respuesta de acuse y su cuarentena.

Bases conservadas para reproducir la investigación: `mxfacil_cfdi_sandbox_53aab699b130` y `mxfacil_cfdi_sandbox_f6241ba3011d`. Los comprobantes no se incorporaron a las ventas de la base normal de la aplicación; pueden consultarse también en la organización Test de Facturapi.

Desde la raíz del repositorio, estos comandos generan nuevas operaciones sintéticas en Test:

```powershell
npm --prefix backend run facturacion:validar-sandbox -- --modo comision --permitir-emision-test
npm --prefix backend run facturacion:validar-sandbox -- --modo mercancia --permitir-emision-test
```

Para continuar una ejecución previa, agregar `--reanudar` con la ruta absoluta de su `estado.json` y el mismo modo. El proceso conserva los identificadores y consulta los comprobantes existentes; no se debe cambiar la clave para eludir una emisión incierta.

Desde el 18-11-2026 el probador también admite seleccionar otra referencia Test y cotejar `--organizacion` y `--rfc`, o consultar únicamente la configuración con `--solo-verificar`. Ver los comandos y el procedimiento de [aceptación por RFC](completar-funciones-y-aceptacion.md). Se comprobó por lectura el emisor de Test actual y el rechazo de organización/RFC ajenos, sin crear nuevos CFDI; esto no acredita organizaciones de proveedores que aún no se han configurado.

El script requiere una llave `sk_test_`, MySQL local y producción bloqueada. No forma parte de `npm test`. Las pruebas locales pueden recibir la contraseña del MySQL de auditoría mediante `AUDIT_MYSQL_ROOT_PASSWORD`; los helpers no cargan `.env` ni usan las llaves del proveedor real.

Después de corregir el acuse se ejecutaron **84/84 pruebas del backend** y **3/3 recorridos de navegador en Edge**, incluidos el rechazo de acuse ajeno, su recuperación sin reemisión y la protección al descargar archivos antiguos. Estas regresiones usan proveedor simulado; son independientes de los seis comprobantes emitidos en el sandbox real. La revisión final de la base normal conservó 32 pedidos, 32 pagos y cero facturas; los comprobantes sintéticos permanecen en sus bases aisladas.

## Límites de esta aceptación

Se validó **una organización real de Test**, utilizada en dos instalaciones aisladas para los escenarios de comisión y mercancía. El emisor local que representa al proveedor receptor de la comisión permanece deshabilitado y sin conexión externa; no constituye una segunda organización validada. El aislamiento real entre varios RFC requiere las organizaciones y llaves de los proveedores.

Los conceptos, perfiles e impuestos son ilustrativos. No se clasificó ni se revisó el catálogo comercial. Tampoco se validaron CSD reales, manifiestos, retenciones de plataforma, factura global, sellos criptográficos ni envío de correo. Las pruebas no se enviaron al SAT y no tienen validez fiscal, según el [alcance del ambiente Test](https://docs.facturapi.io/docs/getting-started/concepts/).

La preparación de producción —plan contratado, identidad fiscal exacta, facultades, CSD y manifiesto por RFC— sigue pendiente. Esta aceptación no autoriza activar Live.
