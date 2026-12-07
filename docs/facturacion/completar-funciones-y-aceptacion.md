# Completar funciones fiscales y aceptación por RFC

Revisión del 18-11-2026. Modelo confirmado por el propietario: **Comercio Fácil operará como persona moral; sus proveedores serán personas físicas**. Cada proveedor vende la mercancía al comprador. Comercio Fácil cobra su comisión al proveedor y la descuenta de lo recaudado por su cuenta.

Las funciones de retenciones de plataforma, factura global y devolución parcial requieren desarrollo. Este documento define los insumos y los criterios de aceptación; no asigna tasas fiscales ni activa esas funciones.

## 1. Entregar al contador un caso completo

Presentar la constancia fiscal de la empresa, un proveedor representativo, el catálogo de productos y un ejemplo de venta/cobro/liquidación. Las constancias y datos privados se comparten por el canal acordado con el contador, no como llaves o contraseñas en el chat.

Texto sugerido para solicitar la revisión:

> Comercio Fácil es una persona moral que intermedia ventas de mercancía de proveedores personas físicas. Cobra al comprador por cuenta del proveedor y descuenta una comisión. Necesitamos confirmar las obligaciones de retención e información aplicables al ejercicio de operación, sus bases y tasas, el IVA de la comisión y el tratamiento de cada producto. Favor de definir comprobantes, complementos, periodicidad de emisión y entero, y el tratamiento de devoluciones, pagos parciales y operaciones a público en general. La implementación actual aún no cubre esos tres flujos.

Pedir una matriz escrita con estos campos:

| Tema | Definición requerida |
|---|---|
| Empresa | RFC, nombre fiscal, residencia, régimen, domicilio y obligaciones de la plataforma. |
| Proveedores PF | Régimen y residencia, validación del RFC y casos particulares o excepciones del sector primario. |
| Retenciones | Si proceden; base, tasa ISR/IVA y otros impuestos aplicables, fecha de vigencia y fundamento por supuesto. |
| Documentos y declaraciones | CFDI y complemento aplicables, periodo, plazos de emisión, entero e informativas; responsable de presentarlos. |
| Comisión | Base del porcentaje pactado y si su IVA está incluido o se agrega; cambios cuando hay devolución. |
| Productos | Claves SAT, unidades y tratamiento IVA16, IVA0, exento o no objeto para cada SKU real. |
| Global | Operaciones elegibles, periodicidad y corte por proveedor; tratamiento de solicitudes nominativas posteriores. |
| Devoluciones | Cantidades/importes autorizados, comisión que se devuelve, flete, reposición y tratamiento cuando hay PPD/REP. |

La normativa 2026 contempla el CFDI de retenciones y el complemento de Servicios Plataformas Tecnológicas para los sujetos y supuestos que señala. El contador debe confirmar cuáles corresponden a este negocio. Debe revisar la [LIF 2026, artículo 25, fracción VI, publicación DOF conservada por la Cámara de Diputados](https://gaceta.diputados.gob.mx/PDF/66/2025/oct/DOF07NOV2025-LeyIngresos2026.pdf), la LISR, la LIVA y la [RMF del ejercicio](https://www.sat.gob.mx/minisitio/NormatividadRMFyRGCE/normatividad_rmf_rgce2026.html). Si el inicio de operación es en otro ejercicio, usar las reglas vigentes en ese periodo.

## 2. Desarrollo del módulo de retenciones

Con la matriz definida, implementar:

1. Perfil fiscal y reglas versionadas por fecha para cada proveedor. Un perfil pendiente de revisión debe bloquear la liquidación fiscal que lo requiera.
2. Libro de cobros, devoluciones, comisión e impuestos retenidos, con movimientos trazables por operación. Mantener separadas la comisión y la retención fiscal.
3. Liquidación revisable: importe cobrado atribuible al proveedor menos comisión con su IVA, retenciones aplicables y devoluciones/ajustes autorizados. Conservar el desglose y su evidencia.
4. Flujo del CFDI de Retenciones e Información de Pagos y del complemento que corresponda. Confirmar el contrato técnico de ese complemento con Facturapi antes de darlo por soportado; no insertar estos documentos dentro del flujo actual I/E/P como si fueran un ingreso.
5. Descarga XML/PDF, conciliación, permisos, auditoría e información necesaria para declaraciones y enteros. Emitir el comprobante no realiza por sí solo el pago del impuesto al SAT.

Aceptación: los cálculos coinciden con los ejemplos del contador; el neto coincide con la liquidación; dos solicitudes no duplican retención ni comprobante; los ajustes conservan la operación original y su periodo. La factura de comisión al proveedor sigue siendo un documento separado.

Fuente del servicio: [API de retenciones de Facturapi](https://docs.facturapi.io/api/).

## 3. Desarrollo de factura global

Cada proveedor debe emitir la global de sus propias ventas elegibles. Comercio Fácil conserva únicamente la facturación de su comisión.

Implementar un cierre por RFC, periodo y domicilio de expedición, que reúna los tickets elegibles definidos por el contador y conserve sus impuestos. Debe excluir operaciones ya facturadas individualmente y las que no procedan en el corte. Cada ticket debe quedar ligado al CFDI global que lo incluyó para impedir su doble facturación.

Agregar revisión antes de emitir, XML/PDF, idempotencia, correcciones y tratamiento de la solicitud nominativa posterior de un ticket ya incluido. Ese procedimiento debe conservar las relaciones y cancelaciones aplicables; no basta con volver a emitir la venta.

Aceptación: la suma de los tickets coincide con bases, impuestos y total de la global; cada operación aparece una sola vez; los proveedores y periodos permanecen separados y las correcciones no duplican ingresos. La API del proveedor tiene [flujos de recibos y facturación global](https://docs.facturapi.io/docs/guides/receipts/), pero su uso requiere integrarlos con el libro de ventas de esta aplicación.

## 4. Desarrollo de devoluciones parciales

Agregar un registro de devoluciones por partidas, cantidades, bases e impuestos. Calcular el saldo máximo a devolver después de devoluciones anteriores y de solicitudes todavía pendientes de conciliación.

La operación debe registrar o ejecutar el reembolso por el canal correspondiente y confirmar su resultado, emitir el egreso por el importe devuelto con la relación aplicable y actualizar la liquidación del proveedor. La factura de mercancía la ajusta su emisor proveedor; un ajuste de la comisión corresponde a Comercio Fácil según la política acordada.

El pago sólo pasa a totalmente reembolsado cuando la suma conciliada alcanza su importe completo. El stock se repone según la recepción/autorización real de la mercancía y la política acordada. PPD/REP requieren reglas propias de saldo y corrección revisadas con el contador.

Ejemplo de aceptación: una compra de 5 unidades permite devolver 2 y conservar las otras 3. Repetir la solicitud no vuelve a devolver dinero, el acumulado no excede lo cobrado y el egreso coincide con las partidas e impuestos. Un timeout se concilia antes de iniciar otro reembolso.

Fuente del documento fiscal: [egresos en Facturapi](https://docs.facturapi.io/docs/guides/invoices/egreso/).

## 5. Preparar un proveedor piloto

Empezar con una persona física que haya autorizado la emisión con su RFC y reunir sus datos fiscales. En Facturapi crear su organización, configurar su CSD y completar el manifiesto cuando corresponda. El titular carga los archivos privados y firma directamente en el portal.

Guardar la Test Secret Key de esa organización en el backend con una referencia independiente, por ejemplo `BILLING_KEY_PROVEEDOR_1_TEST`. Registrar su ID de proveedor comercial correcto, organización y referencia en `/admin/facturacion`, ambiente Test. En el formulario se escribe el nombre de la variable, no su contenido.

Fuente: [organizaciones multi-RFC](https://docs.facturapi.io/docs/guides/organizations/) y [configuración de organización](https://docs.facturapi.io/docs/getting-started/organization-onboarding/).

## 6. Ejecutar la aceptación por organización

El probador permite seleccionar `--secreto-ref`, `--organizacion` y `--rfc`. Para otro emisor, el ID y RFC esperados son obligatorios; una llave ajena o una identidad diferente detienen el proceso antes de crear la base de ensayo o un CFDI.

Desde la raíz del proyecto, reemplazar localmente los valores de ejemplo:

```powershell
$organizacionProveedor = 'ID_ORGANIZACION_DEL_PROVEEDOR'
$rfcProveedor = 'RFC_REAL_DEL_PROVEEDOR'
npm --prefix backend run facturacion:validar-sandbox -- --modo mercancia --secreto-ref BILLING_KEY_PROVEEDOR_1_TEST --organizacion $organizacionProveedor --rfc $rfcProveedor --solo-verificar
```

Esto hace una consulta de configuración en Test y guarda su evidencia; no emite facturas. Registra el certificado que reporta Facturapi, sin afirmar su validación criptográfica.

Para el ensayo de emisión, repetir las mismas opciones sustituyendo `--solo-verificar` por `--permitir-emision-test`. Se utilizan ventas sintéticas en una base aislada. Se comprueban PUE, PPD, dos REP, devolución total, recuperación, duplicados y cancelación. Los flujos nuevos del punto 3 del encargo se añaden a esta matriz cuando estén implementados.

Para reanudar una ejecución, conservar las opciones del emisor y agregar `--reanudar` con la ruta absoluta del `estado.json`. La referencia de secreto, organización y RFC quedan ligados a la ejecución. El contenido de una llave se puede rotar por otra de la misma organización, conservando la identidad.

Si Facturapi devuelve una identidad de prueba distinta del RFC real esperado, detener la aceptación por RFC y aclarar el comportamiento con el proveedor. Una prueba con un RFC genérico de ensayo no demuestra que el CSD del proveedor real esté aceptado.

La evidencia de aceptación debe incluir:

| Comprobación | Evidencia requerida por emisor |
|---|---|
| Identidad | RFC, nombre, régimen, CP, organización, ambiente y referencia de secreto correctos. |
| Mercancía | Emisor proveedor y receptor comprador; UUID, XML y total consistentes. |
| Comisión | Emisor Comercio Fácil y receptor proveedor; documento y liquidación separados de la venta de mercancía. |
| Pagos y ajustes | Saldo PPD/REP, devolución/egreso y correcciones sin duplicados. |
| Separación | Las credenciales y permisos de un proveedor no permiten operar documentos de otro; usar al menos dos organizaciones distintas para demostrarlo. |
| Cancelación | Estado confirmado y acuse original con RFC/UUID coincidentes; una descarga HTTP 200 no acredita por sí sola el resultado. |
| Recuperación | Una caída o timeout se recupera con los mismos IDs, sin otra emisión. |

El escenario `mercancia` de cada organización valida su contrato de emisión. El escenario de `comision` aislado de Comercio Fácil usa un receptor sintético; la aceptación final debe enlazar también una venta y la comisión al proveedor real correcto en un ensayo coordinado de las dos organizaciones.

## 7. Cerrar el pendiente del acuse

El sandbox devolvió un acuse ajeno en la [prueba del 17-11-2026](sandbox-real-2026-11-17.md). El módulo lo rechaza por RFC/UUID y conserva ese pendiente. Pedir a Facturapi aclaración y una forma de ensayar un acuse atribuible al comprobante.

Si ese entorno únicamente ofrece un ejemplo, cerrar allí sólo la prueba de consulta y rechazo de acuse ajeno. La aceptación de un acuse individual correcto se completa con una operación comercial real y una cancelación procedente en producción controlada, una vez preparados los emisores y autorizada esa fase. Conservar el XML original, su hash, el resultado de la consulta del proveedor y la verificación independiente ante el SAT. El cotejo del módulo no verifica XMLDSig ni sustituye la consulta SAT.

El soporte y las pruebas técnicas no presentan por sí solos declaraciones ni pagan retenciones. La habilitación de Live permanece pendiente de la revisión fiscal y operativa completa.
