# Evidencia de pruebas de facturación

Fecha de ejecución: 16-11-2026. Windows, Node 24, MySQL 8 local en `127.0.0.1:3318`, navegador Microsoft Edge mediante Playwright. Los datos son sintéticos, las bases se crean con nombre aleatorio `mxfacil_audit[_ui]_<12 hex>` y los helpers no cargan `.env`. No se usó una base comercial, un CSD real ni un PAC en red.

Este documento conserva la evidencia local del 16-11-2026. La [validación externa del 17-11-2026](sandbox-real-2026-11-17.md) es una ejecución posterior contra Facturapi Test, con seis comprobantes, XML/PDF e idempotencia comprobados. Los pendientes de sandbox que aparecen en la matriz histórica deben leerse junto con ese resultado y su limitación de acuse.

## Resultados

| Comprobación | Resultado observado |
|---|---|
| `npm --prefix backend test` | **82/82** pruebas; incluye las 29 fiscales y regresión de compras, pasarelas, reservas, proveedores, envíos, Pro y reseñas. |
| `npm --prefix backend run test:facturacion` | **29/29** después de los últimos cambios: 9 de dominio/contrato/XML y 20 HTTP/MySQL. |
| `npm --prefix frontend test` | **85/85**, en 18 archivos, incluida la UI fiscal y la regresión de precios. |
| `npm --prefix frontend run test:facturacion:e2e` | **3/3** recorridos en navegador con API y MySQL reales locales; proveedor fiscal simulado. |
| `npm --prefix frontend run lint` | Correcto. |
| `npm --prefix frontend run build` | Correcto; 120 módulos. Módulo fiscal cargado de forma diferida, aproximadamente 25.25 kB / 7.01 kB gzip. |
| Auditoría npm backend | 0 vulnerabilidades reportadas, 197 dependencias contabilizadas. |
| Auditoría npm frontend | 0 vulnerabilidades después de la actualización compatible; no significa ausencia de vulnerabilidades desconocidas. |
| `git diff --check` | Correcto; solo avisos Git de conversión LF/CRLF. |
| Migración 015 | Se ejecuta en esquema aislado y se repite conservando pedido/pago. No se ejecutó sobre la base comercial. |
| Revisión visual | Capturas de escritorio 1440×1000 y móvil 390×844, revisadas; sin desbordamiento horizontal de página móvil. Las tablas pueden desplazarse dentro de su contenedor. |

La regresión completa del backend se ejecutó antes de los últimos refinamientos del detalle/recuperación; el conjunto fiscal completo se volvió a ejecutar sobre el código final. No se suman esas ejecuciones como si fueran pruebas distintas.

## Matriz de los 30 casos solicitados

“Local” significa cálculo real, API real y/o base real según el caso, con respuestas **sintéticas** del proveedor. Ninguna fila que mencione timbrado equivale a aceptación fiscal externa.

| # | Caso | Evidencia y alcance |
|---|---|---|
| 1 | Emisión correcta | Local y navegador: respuesta + XML consistente, cifrado y archivos; estado `prueba`. **Timbrado real bloqueado.** |
| 2 | RFC inválido | Dominio, HTTP y formulario móvil lo rechazan. |
| 3 | Datos incompletos | Nombre vacío/perfil incompleto rechazados; campos requeridos en UI. |
| 4 | Régimen/uso incompatible | Catálogos y HTTP rechazan combinaciones. |
| 5 | IVA16 | Cálculo exacto y pedido/factura integrado. |
| 6 | IVA0 | Cálculo, compra con SKU clasificado y factura. |
| 7 | Exento | Conserva factor Exento y ausencia de tasa/importe; pedido mixto y cotejo XML. |
| 8 | Tratamientos mixtos | IVA16/0/exento; separación por proveedor; UI carrito concilia. |
| 9 | Descuentos/redondeos | Dominio con seis decimales, acumulación, descuento excesivo y primitiva de retención. **No es un flujo comercial de descuentos/retenciones habilitado.** |
| 10 | Varios productos | HTTP con cantidades múltiples y dos proveedores. |
| 11 | PUE | Exige cobro aprobado; bloqueo de pago/pedido con importes distintos. |
| 12 | PPD | Venta contra entrega pasa a proceso mediante API; factura con forma 99. |
| 13 | Pago parcial | Dos cobros hasta liquidar; exceso, referencia duplicada concurrente y parcialidad anterior incierta bloqueados. |
| 14 | REP | HTTP y navegador, total cero, saldo/importe, XML Pagos 2.0 cotejado. **Sandbox real pendiente.** |
| 15 | Duplicación | Preparación y emisión concurrentes producen un solo ID y POST; cambio de datos devuelve conflicto. |
| 16 | Cancelación aceptada | Local confirma `canceled` vía GET, almacena acuse; recuperación posterior de acuse fallido. |
| 17 | Pendiente/rechazada | Mantiene pendiente; respuesta rechazada regresa al estado confirmado sin inventar aceptación. |
| 18 | Sustitución | Nuevo I con relación 04, mismo emisor; cancelación 01 exige sustituto emitido relacionado. XML verifica UUID/relación. |
| 19 | Devolución/E | Reembolso por API comercial, E total con relación 01; se rechaza antes de registrar reembolso. |
| 20 | Global | **No habilitada.** RFC genérico rechazado; motivo 04 bloqueado. Definición fiscal/comercial y flujo pendientes. |
| 21 | Autenticación PAC | Rechazo 401 simulado, sin UUID y con reintento explícito después de corregir. |
| 22 | Timeout de timbrado | Respuesta perdida tras crear en simulador; se recupera por GET sin segundo POST. |
| 23 | Respuesta inválida | Identidad, total, UUID, impuesto, namespace, relación, ausencia de timbre, XML XXE/DOCTYPE y JSON inválido rechazados. |
| 24 | Certificado inválido/vencido/ajeno | Validación de metadatos de CSD vencido y organización ajena; separación test/live. **No se probó CSD criptográfico ni su estado SAT real.** |
| 25 | Pérdida de conexión | Permanece en verificación; consultas vacías no disparan otro POST. |
| 26 | Sin autorización | JWT, CSRF, roles de administración y acceso a expediente comprobados en HTTP. |
| 27 | Emisor ajeno | Comprador distinto y vendedor de otra organización reciben 404; listados no filtran datos ajenos. |
| 28 | PDF fallido | XML sigue confirmado; recuperación de PDF sin reemisión. El PDF del simulador solo sirve como fixture, no como representación fiscal validada. |
| 29 | Operación interrumpida | Worker recupera envío durable; fallo local al archivar después del POST no duplica emisión. |
| 30 | Consistencia | Snapshots, cifrado/hash, impuesto histórico incompatible, origen cambiado, pago con importe distinto y cancelación de pedido con CFDI pendiente/emitido. |

Adicionalmente: comisión facturada al RFC del proveedor y no al comprador, bloqueo de live sin autorización, fallo de carga de UI recuperable, ausencia de éxito ante respuesta incierta, aislamiento móvil y conservación de las funcionalidades anteriores.

## Recorridos de navegador

1. Login real del comprador → editar perfil → consultar emisor de su pedido → preparar → solicitar emisión de prueba → descargar XML y PDF con prefijo PRUEBA. Sin acciones del emisor para el comprador.
2. Login real del vendedor → PPD de una venta → emitir en test → registrar cobro parcial → preparar/emitir REP → solicitar cancelación → comprobar confirmación y acuse.
3. Login de otra cuenta en móvil → no ve comprobantes ajenos → RFC incorrecto muestra validación → comprobar ancho y captura.

La API del navegador está en 3008 y Vite en 5178. `backend/test/serve-facturacion.js` instala el simulador solo en ese proceso de pruebas. El backend normal no importa el simulador. No se envió ningún correo real.

Artefactos locales ignorados por Git: `.audit/facturacion-desktop.png`, `.audit/facturacion-mobile.png`; trazas y capturas de fallo en `.audit/facturacion-e2e` cuando haya fallos. Todas las identidades usadas en esas capturas son sintéticas.

## Incidencias corregidas durante la ejecución

- Las primeras pruebas HTTP no pudieron abrir sockets por restricciones del entorno (`EACCES`). Se ejecutaron después con permiso para conexiones locales. Una ejecución posterior encontró MySQL detenido (`ECONNREFUSED`); se inició únicamente la instancia de auditoría y se repitieron correctamente. No se atribuyen esos fallos al PAC.
- El primer lint señaló el patrón de actualización de estado desde un efecto; se corrigió la carga asíncrona y lint pasó.
- La primera corrida Playwright tuvo dos fallos de selectores: varios elementos `status` y localización del `select` por etiqueta. Se usaron mensajes precisos y el rol accesible `combobox`; las corridas posteriores pasaron 3/3.
- npm audit encontró tres alertas moderadas en herramientas de desarrollo relacionadas con minimatch/eslint. Se actualizaron dentro de rangos compatibles y se volvió a comprobar build/lint/regresión: 0 alertas reportadas.

No quedan fallos locales conocidos en las comprobaciones ejecutadas. Las pruebas externas siguientes permanecen bloqueadas y no se cuentan como aprobadas.

## Aceptación externa pendiente

Cuenta y llaves test de Facturapi, organización y contrato con certificador; rechazo real de RFC/nombre/CP, generación XSD/XSLT/sellos, validación independiente de XML, CSD real/revocado/vencido, cuotas y concurrencia del proveedor, estados/cancelaciones efectivas SAT, PDF/QR oficial, entrega de correo y pruebas de carga. Tampoco se ensayó restauración completa de una base comercial con timbrados externos posteriores a su respaldo.

No hay autorización para producción. No se inventan resultados, sellos ni UUID como si fueran emitidos por SAT.

## Reproducir

Instalar dependencias con los lockfiles. Preparar una instancia MySQL de **auditoría exclusiva** en 127.0.0.1:3318, usuario root sin contraseña, sin exposición de red externa y sin datos comerciales. Los helpers fuerzan ese host/puerto y generan otra base en cada proceso; no toman `DB_NAME` de `.env`. No apuntar el puerto de auditoría a una base productiva. Los datos sintéticos se conservan para diagnóstico; su limpieza debe limitarse a las bases aleatorias de auditoría verificadas.

```powershell
npm --prefix backend run test:facturacion
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix frontend run test:facturacion:e2e
```

Las pruebas de dominio se pueden ejecutar sin MySQL: `node --test backend/test/facturacion-domain.test.js`. Playwright usa Edge instalado; para Chrome instalado establecer `PLAYWRIGHT_CHANNEL=chrome` en el entorno del proceso. Los puertos 3008 y 5178 deben estar libres. No se reutiliza un servidor existente para evitar confundir un entorno real con el de prueba.

Las pruebas locales no requieren ni deben recibir certificados o llaves productivas. Para la aceptación en sandbox seguir [operación](operacion.md) en una instalación separada y registrar evidencia nueva identificada como sandbox real.
