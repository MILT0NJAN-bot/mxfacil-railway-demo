# Instalación y operación de facturación

Implementación del 16-11-2026, con [validación del sandbox real de Facturapi el 17-11-2026](sandbox-real-2026-11-17.md). **Sin despliegue ni habilitación de producción.** El propietario confirmó que cada proveedor factura la mercancía y Comercio Fácil factura al proveedor su comisión descontada de la cobranza. Siguen pendientes la preparación productiva, los CSD por emisor y las decisiones fiscales del alcance.

Leer también [investigación](investigacion-fiscal.md), [arquitectura](arquitectura.md), [pruebas](pruebas.md) y [entrega y limitaciones](entrega.md).

## Requisitos e instalación

Node 24, MySQL 8/InnoDB y dependencias de los dos proyectos. Ejecutar desde la raíz:

```powershell
npm --prefix backend ci
npm --prefix frontend ci
```

La migración nueva es `backend/migrations/015_facturacion.sql`. Aplicar primero las migraciones previas que correspondan a la instalación. Hacer un respaldo y restaurarlo en una base aislada antes de migrar la base comercial. El archivo crea nueve tablas nuevas; no modifica cobros históricos ni rellena datos fiscales. Se probó su repetición sin perder pedidos. `IF NOT EXISTS` no sustituye la comparación del esquema si ya existen tablas fiscales creadas por otra versión.

En una sesión MySQL conectada a la base elegida, desde la raíz del proyecto:

```sql
SOURCE backend/migrations/015_facturacion.sql;
```

**No ejecutar `backend/db/init.sql` sobre una base existente:** ese archivo inicializa el proyecto y contiene operaciones de recreación de base. La incorporación del esquema fiscal allí sirve para instalaciones nuevas y pruebas.

Las tablas son `fiscal_emisor`, `fiscal_perfil`, `fiscal_producto`, `fiscal_partida_pedido`, `fiscal_factura`, `fiscal_archivo`, `fiscal_evento`, `fiscal_cobro`, `fiscal_cancelacion`. Las claves foráneas impiden borrar entidades con evidencia fiscal. Los conceptos, impuestos y relaciones se guardan dentro de una instantánea cifrada de cada factura.

El puerto MySQL publicado por Docker se configura con `MYSQL_LOCAL_PORT` (predeterminado `3307`). Si está ocupado por otro proyecto, elegir uno libre y usar el mismo número en `DB_PORT` para el backend ejecutado fuera de Docker; por ejemplo, `MYSQL_LOCAL_PORT=3318`, `DB_PORT=3318` y `DB_HOST=127.0.0.1`. El backend dentro de Docker sigue usando `DB_HOST=db` y `DB_PORT=3306`. Conservar el volumen de datos al recrear el contenedor y verificar previamente el respaldo y su restauración.

## Cuenta, certificados y secretos

Ver la [guía de configuración de Facturapi y CSD](configurar-facturapi.md) para completar los pasos desde el portal y registrar cada emisor en esta aplicación.

1. Crear una cuenta y empezar con la API en ambiente Test, que no requiere una suscripción de pago. Antes de operar en producción, contratar el plan correspondiente a las organizaciones participantes y confirmar por contrato razón social del PAC certificador, autorización SAT vigente, precios, límites, soporte, almacenamiento, privacidad y recuperación. Facturapi es el integrador seleccionado; no se afirma que su marca sea por sí misma un PAC autorizado.
2. Crear una organización por RFC emisor; cada organización tiene ambientes Test y Live, sin duplicarla en Facturapi para cambiar de ambiente. Registrar RFC, nombre exacto, régimen y CP de expedición. Recabar autorización del proveedor para emitir con su RFC.
3. Configurar **directamente en el portal Facturapi** el CSD del emisor: `.cer`, `.key` y contraseña, además del manifiesto/requisitos que indique el proveedor. El backend no recibe e.firma ni almacena archivos de llave privada. Un CSD real debe pertenecer al RFC y estar vigente y habilitado.
4. Obtener ID de organización y llave **de organización** `sk_test_…`. Las llaves `sk_user_…` no se aceptan. La llave `sk_live_…` se configura únicamente después de las validaciones y autorización expresa del propietario.
5. Guardar secretos en el gestor del despliegue o en `backend/.env` local excluido de Git. No enviarlos por chat, URL, frontend ni logs.

Variables nuevas (ver `backend/.env.example`):

| Variable | Uso |
|---|---|
| `BILLING_ENCRYPTION_KEY` | 32 bytes aleatorios, codificados en 64 caracteres hex. Clave AES-256-GCM independiente de JWT y CSRF. |
| `BILLING_KEY_<EMISOR>_<AMBIENTE>` | Llave de organización. El nombre debe coincidir exactamente con `secreto_ref` registrado en la UI. |
| `BILLING_PRODUCTION_AUTHORIZED=false` | Bloqueo de operaciones reales. Cambiarlo requiere autorización expresa del propietario. |
| `BILLING_FISCAL_REVIEW_APPROVED=false` | Confirmación operativa de que el responsable fiscal revisó el alcance. No sustituye esa revisión. |
| `BILLING_TAX_PRICING_ENABLED=false` | Preserva el cálculo anterior mientras se clasifica el catálogo. Activarlo cambia solo nuevos pedidos a IVA por SKU/proveedor. Es requisito para emitir en producción. |
| `BILLING_WORKER_ENABLED=false` | Activa el proceso separado de conciliación. No inicia emisiones desde borradores. |

Generar la clave de cifrado en un entorno privado; por ejemplo con `crypto.randomBytes(32).toString('hex')` de Node. Respaldarla separada de la base. Perderla hace ilegibles perfiles, instantáneas y archivos. Cambiarla directamente impide leer los datos existentes: la rotación requiere un procedimiento de recifrado y restauración previamente probado, aún no automatizado.

Reiniciar API y worker tras configurar variables. No existen credenciales de producción embebidas ni una modalidad simulada en el código de la aplicación. Los simuladores están exclusivamente en `backend/test`.

## Administración

Abrir `/admin/facturacion`. En configuración fiscal:

1. Registrar emisor proveedor con el ID comercial correcto, o el único emisor plataforma para comisiones. Elegir `test`, organización, nombre de variable del secreto y serie. El registro empieza deshabilitado.
2. “Verificar y habilitar” consulta `/organizations/me` y coteja organización, RFC, nombre, régimen y CP. En `live` exige además organización lista, certificado presente y vigencia. No prueba que el CSD haya sido validado criptográficamente por esta aplicación.
3. Clasificar cada SKU con claves SAT específicas de producto/servicio y unidad, y tratamiento IVA16, IVA0, EXENTO o NO_OBJETO. La clasificación debe corresponder al bien y presentación reales; las categorías del catálogo comercial no la determinan.
4. Revisar todos los SKU y pedidos de prueba antes de activar `BILLING_TAX_PRICING_ENABLED=true`. Los productos sin clasificación dejan de ser comprables; se muestran como temporalmente no disponibles. Los nuevos pedidos conservan la clasificación y nombre de cada partida. Cambiar un producto después no modifica la factura de esa compra.
5. Registrar datos fiscales propios de cada proveedor receptor de comisión. Su RFC debe coincidir con el emisor proveedor del mismo ambiente.

La comisión usa la diferencia entre precio público antes de IVA y precio base, por cantidad y proveedor. Con base 100 y precio público 102, la base de comisión es 2; si el tratamiento revisado es IVA16, su CFDI suma 2.32. El emisor es Comercio Fácil y el receptor el proveedor. La liquidación debe respaldar la retención de ese importe. El módulo **no ejecuta transferencias al proveedor**, no liquida obligaciones de retenciones fiscales y no prueba que una referencia textual sea un comprobante bancario auténtico.

La configuración se restringe a administración. Los datos de identidad fiscal de un emisor no tienen un editor genérico que pueda cambiar el RFC de comprobantes previos. La rotación de la llave API debe conservar la misma organización, RFC y ambiente, actualizando el secreto en su variable; no reasignar una referencia a otra organización.

## Compradores y proveedores

Comprador: desde el detalle de compra abrir Facturación, o entrar a `/mis-facturas`. Guardar RFC, nombre, régimen, CP, uso y correo opcional. Consultar proveedores de la compra, elegir emisor y forma de pago comprobada; preparar y revisar antes de solicitar emisión. Una compra multivendedor genera un documento separado por proveedor. Guardar un perfil valida formato/catálogos, no inscripción ni concordancia oficial ante SAT.

Proveedor: `/vendedor/facturacion`. Puede ver comprobantes de su emisor y operar ajustes/cancelaciones. Al comprar a otro proveedor, puede usar `/mis-facturas` como receptor. Los permisos se comprueban nuevamente en servidor.

PUE exige pago completo aprobado. La forma debe elegirse con evidencia de cómo se pagó, no por el nombre comercial de la pasarela. El integrador y el responsable fiscal deben validar casos de intermediarios y formas especiales; no hay clasificación automática del subtipo de tarjeta a partir de Stripe/PayPal/MP.

PPD exige que el emisor/admin autorice la venta y el pedido esté en proceso, enviado o entregado. Se usa forma 99. Al recibir dinero, abrir operaciones del emisor, registrar monto, fecha ISO8601 con zona, forma y referencia única. El módulo reserva saldo y prepara el REP; **todavía debe solicitarse su emisión**. Un REP anterior incierto bloquea el siguiente. El libro fiscal no cambia automáticamente el estado del pago comercial; conciliar ambos registros al cerrar el pedido.

Cada parcialidad conserva saldo anterior, importe y número secuencial; se prorratean las bases fiscales acumulativamente. Se admite un pago, una moneda MXN y una factura relacionada por REP. Los datos de pago se muestran en el detalle aunque el Total del CFDI P sea cero. El responsable debe vigilar el plazo fiscal del REP y no esperar a que el worker detecte un cobro que nunca se registró.

Devolución total: primero registrar el reembolso real mediante el flujo comercial de pagos y su evidencia. Después preparar E con relación 01 al ingreso. No se emiten importes negativos ni se altera el XML original. Descuentos comerciales posteriores, devoluciones parciales o con REP activos requieren un flujo contable adicional; no deben forzarse por este formulario.

Sustitución: con el mismo RFC receptor, actualizar el perfil, preparar ingreso sustituto con relación 04, emitirlo y luego solicitar cancelar el anterior por motivo 01, eligiendo el sustituto. No se duplica una operación con nueva clave para eludir la idempotencia. Cambios de RFC o sustituciones de REP/egresos requieren un procedimiento de corrección adicional.

Cancelar: solo el emisor/admin, con motivo y evidencia. El motivo 04 está bloqueado porque no hay globales implementadas. La aplicación confirma consultando al proveedor; un HTTP 200 o esperar tres días no equivale a cancelación. Una factura pendiente/emitida evita cancelar automáticamente un pedido no cobrado hasta resolver su situación fiscal.

XML/PDF/acuse solo se descargan autenticado desde el detalle. El envío por correo usa exclusivamente el correo del receptor congelado al preparar el documento; “aceptado por el proveedor” no significa entrega al buzón. En test todos los archivos tienen prefijo `PRUEBA-` y el estado no se llama timbrada.

## Worker y recuperación

Desde la raíz, con variables configuradas:

```powershell
npm --prefix backend run facturacion:worker
# Una pasada para diagnóstico:
npm --prefix backend run facturacion:worker -- --once
```

Supervisar el proceso con reinicio ante caída; requiere la misma base, clave de cifrado y referencias de secretos que la API. Reclama hasta 10 documentos por pasada, con exclusión de 120 segundos y solicitudes HTTP de hasta 20 segundos. Revisa cada 10 segundos; ante error incierto aplica espera exponencial hasta 6 horas. Después de 12 intentos fallidos deja revisión manual. Un estado pendiente válido del proveedor puede seguir consultándose; el número de intentos y antigüedad requieren vigilancia.

La solicitud durable se registra antes del POST y se identifica con UUID local estable como `external_id` e `idempotency_key`. Tras caída o timeout se busca/consulta; **una búsqueda vacía no autoriza otro POST**. No se modifica `enviado_en`, clave de origen ni UUID manualmente para reemitir. Conservar evidencia y coordinar con soporte del proveedor si no existe resultado concluyente.

| Síntoma | Acción |
|---|---|
| Falta migración / `BILLING_NOT_CONFIGURED` | Revisar esquema, clave de cifrado y referencia del secreto del ambiente. |
| `PAC_ISSUER_MISMATCH` / CSD no listo | Corregir organización y certificado directamente en el proveedor. No reasignar otro RFC. |
| `ORDER_TAX_MISMATCH` / `ORDER_CHANGED` | Conciliar la operación comercial; no editar importes históricos para hacer pasar un timbrado. |
| `PAC_HTTP_401` antes de emitir | Corregir llave y solicitar reintento explícito; el rechazo definitivo no marca timbrado. |
| Timeout, 409, 429, 5xx, respuesta inconsistente | “Consultar estado y recuperar archivos”; conservar pendiente/verificación hasta evidencia concluyente. |
| XML no coincide con identidad, impuestos, relaciones o total | No se confirma; investigar con el proveedor usando el ID local y el de PAC. |
| XML confirmado, PDF pendiente | Recuperar archivos; nunca reemitir para regenerar PDF. |
| Cancelada sin acuse | Recuperar archivos; permanece cancelada. |
| `PAC_RECEIPT_MISMATCH` | El acuse no corresponde al RFC/UUID o es inválido. Permanece pendiente de un acuse correcto; no sirve como evidencia del comprobante. En el sandbox se observó una respuesta con datos ajenos. |
| Cancelación incierta o rechazada | Consultar historial/proveedor; no repetir automáticamente DELETE. Un rechazo permite nueva solicitud explícita y justificada. |
| REP cancelado | El cobro sigue existiendo. Se bloquean nuevas parcialidades hasta una corrección fiscal revisada; la sustitución del REP no está automatizada. |

La pantalla refleja el estado **reportado por el proveedor**, no una consulta independiente al SAT. Para una comprobación independiente usar el [verificador SAT](https://wwwmat.sat.gob.mx/aplicacion/80523/verifica-tus-facturas-electronicas), cotejar XML, UUID, emisor/receptor/total y conservar evidencia con fecha. `validacion_sat` permanece `false` en la API; no se falsea esa validación.

## Actualizar catálogos

El JSON proviene del XLS oficial 06-11-2026 y conserva URL, fecha de revisión y SHA-256 del original. La política técnica bloquea mutaciones live con revisión de catálogo de más de 31 días; ese plazo **no es una obligación del SAT**. Descargar y revisar fuente/fechas de vigencia antes de actualizar, no cambiar solo `as_of`.

El script de importación es offline y requiere Python + xlrd como herramientas de mantenimiento (no de ejecución del backend):

```text
python backend/scripts/importar-catalogos-cfdi.py archivo-oficial.xls YYYY-MM-DD backend/src/services/facturacion/catalogos-sat.json URL_OFICIAL_SAT
```

Revisar las columnas si el SAT cambia el diseño del XLS, comparar cambios, ejecutar pruebas y conservar hash del original. No se descargan esquemas ni ejecutan XSLT arbitrarios durante una petición del cliente.

## Respaldo y restauración

Respaldar la **base completa** (pedidos, pagos, emisores, instantáneas, archivos, cobros y auditoría), binlogs y configuración no secreta. Usar snapshots consistentes/InnoDB; almacenar copias cifradas fuera del servidor con acceso restringido. Mantener versiones de la clave de cifrado y llaves de organización en un gestor separado, con recuperación controlada. Definir RPO/RTO y responsables según la operación; el repositorio no configura un servicio externo de respaldos.

No hay borrado automático por antigüedad. La conservación debe considerar CFF 30 y supuestos adicionales, aun después de cancelar o cerrar una cuenta. El hash comprueba integridad del archivo; el registro de eventos no es una bitácora WORM ni resistente a un administrador de base malicioso.

Restauración: detener worker/emisiones; restaurar copia a **otra base aislada**, instalar la versión compatible y recuperar su clave. Verificar lectura/autorización/hash de XML y archivos. Reconciliar con el proveedor todos los envíos posteriores al respaldo usando sus IDs externos, incluidos los registros que pudieron perderse. No reabrir checkout/emisión hasta recuperar esa correspondencia; un respaldo anterior al POST puede olvidar una emisión ya realizada. Este ensayo completo de recuperación comercial queda pendiente del entorno operativo.

Para revertir el despliegue desactivar nuevas emisiones y worker, conservar las tablas y respaldos y volver al código anterior compatible. No hacer `DROP` de tablas fiscales. Una vez que existan pedidos con IVA por SKU, no volver al cálculo universal del 16% sin revisar el impacto.

## Paso a producción

1. Validar con contador la clasificación por SKU, comisión, obligaciones de plataforma/retenciones, globales, momento de emisión, formas efectivas de pago y operaciones excluidas. Si un caso requiere retenciones, global o complemento aún no implementado, **no operarlo por este módulo**. Resolver contratos de intermediación, liquidación y privacidad del sitio.
2. Contratar, configurar test y ejecutar aceptación contra **sandbox real**: I/E/P, impuestos mixtos, CSD inválido, rechazo de datos, 409/timeout, descargas, sustitución, estados y cancelación; cotejar el XML oficial contra XSD/matriz y comprobar sellos por una herramienta independiente. Los tests simulados no cubren esa aceptación.
3. Ensayar migración/backup/restauración en copia; probar carga y supervisión, revisar permisos, TLS y secreto independiente. Validar localmente con `npm --prefix backend test`, `npm --prefix frontend test`, lint/build y las pruebas de navegador.
4. Preparar organizaciones/series live distintas de test. No copiar UUID, folio fiscal, archivos ni solicitudes test a live. Obtener **autorización expresa del propietario** antes de habilitar flags live, desplegar o emitir un comprobante real; esta entrega no la concede.
5. Con autorización, completar CSD/manifiestos y credenciales live, habilitar cada emisor y hacer una operación comercial real controlada. No timbrar datos inventados para probar producción. Comparar XML/PDF y estado SAT y conservar evidencia.
6. Supervisar cobros sin REP, estados inciertos/cancelaciones pendientes, antigüedad, certificados próximos a vencer, catálogo, respaldos y soporte. No se afirma disponibilidad comercial ni cumplimiento integral hasta cerrar las verificaciones anteriores.
