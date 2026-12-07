# Caso ficticio para probar el software el 19 de noviembre de 2026

Caso `CFDI-DEMO-2026-11-19`. Usuarios, RFC, pedidos, cobros, impuestos y comprobantes son ficticios. La aplicación usa una base nueva y un proveedor fiscal simulado en este ensayo local; no utiliza las llaves reales de Facturapi ni CSD. Los impuestos ilustrativos de estos ejemplos no sustituyen la revisión fiscal del catálogo.

## Abrir mañana

1. Abrir Docker Desktop.
2. En la raíz del proyecto, ejecutar con doble clic `Abrir-demo-facturacion.cmd`.
3. Dejar la consola abierta y abrir **http://127.0.0.1:3009/demo**. Allí están los enlaces directos a las pantallas, las cuentas y la guía PDF.
4. Cerrar con Ctrl+C cuando termine el ensayo. Para repetir desde cero, ejecutar nuevamente el lanzador: cada inicio prepara otra base aislada con los mismos tres pedidos iniciales. Las bases anteriores se conservan como evidencia.

Alternativa desde PowerShell en la raíz:

```powershell
npm --prefix backend run facturacion:demo
```

La interfaz está en `http://127.0.0.1:5179`. Los puertos de la instalación normal no se reemplazan. Se requiere Node/dependencias ya instalados y MySQL local en 3318. El lanzador detecta el runtime PDF instalado de Codex y conserva su ubicación en `.audit/facturacion/demo/runtime.json`. Usa la contraseña local de MySQL de la configuración del proyecto; no copia llaves del PAC ni de pasarelas al entorno de demostración.

## Accesos

Contraseña común de demostración: **`CompraPrueba!2026`**.

| Rol | Correo | Uso |
|---|---|---|
| Administrador | `admin@example.test` | Revisar emisores y facturar comisiones. |
| Comprador | `cliente@example.test` | Facturar las compras y descargar documentos. |
| Proveedor Raúl | `vendedor@example.test` | Venta, PPD, REP y devolución. |
| Proveedor Gabriel | `otro-vendedor@example.test` | Segunda factura y separación de permisos. |
| Comprador ajeno | `otra@example.test` | Confirmar que no puede consultar compras/documentos de otra cuenta. |

Cerrar sesión antes de cambiar de rol, o usar perfiles de navegador separados. Estos correos usan el dominio reservado `.test` y no reciben correo real.

## Partes e importes

| Parte | RFC ficticio | Régimen | CP |
|---|---|---|---|
| Comercio Fácil Demostración, persona moral | `CFA260101AB1` | 601 | 06010 |
| Abarrotes del Valle Demo, comprador | `AVD260101CD2` | 601 | 72000 |
| Raúl Pérez Mendoza Demo, persona física | `PEMR900101AB1` | 612 | 72000 |
| Gabriel López Soto Demo, persona física | `LOSG850315CD2` | 612 | 72000 |

Los perfiles usan `G03` para las facturas de ingreso. Los emisores ya están registrados y habilitados exclusivamente en Test: Raúl ID 1, Gabriel ID 2, Comercio Fácil ID 3. Los proveedores comerciales son ID 1 e ID 2.

| Producto | Base del proveedor | Precio público antes de IVA | IVA ilustrativo | Total por unidad |
|---|---:|---:|---:|---:|
| Rastrillo de jardín DEMO, Raúl | 100.00 | 102.00 | 16.32 | 118.32 |
| Frijoles shackamaxon negro DEMO, Gabriel | 200.00 | 204.00 | 0.00 | 204.00 |

## Caso A: compra multivendedor, pedido 1

Contenido: 2 rastrillos y 1 bolsa de frijoles. El pedido está pagado por transferencia simulada y entregado.

1. Entrar como comprador a `/mis-facturas?pedido_id=1`.
2. Pulsar **Consultar proveedores de mi compra**.
3. Elegir Raúl, método **PUE**, forma **03 - Transferencia**. Pulsar **Preparar factura**, revisar y **Solicitar emisión de prueba**.
4. Descargar XML y PDF. Repetir con Gabriel.

| Resultado | Subtotal | IVA | Total |
|---|---:|---:|---:|
| Factura de Raúl al comprador | 204.00 | 32.64 | **236.64** |
| Factura de Gabriel al comprador | 204.00 | 0.00 | **204.00** |
| Pedido completo | 408.00 | 32.64 | **440.64** |

Esperado: dos documentos en estado **Prueba · sin validez fiscal**, cada uno con su emisor y UUID simulado distinto. Al repetir la solicitud de emisión del mismo documento conserva su UUID. Los PDF deben abrir y mostrar el aviso de simulación, emisor, receptor e importes.

## Caso B: comisiones del pedido 1

1. Entrar como administrador a `/admin/facturacion?pedido_id=1`.
2. Elegir emisor **Comercio Fácil Demostración**, PUE, forma 03.
3. Proveedor receptor **1**, evidencia `DEMO-LIQ-001`, clave SAT **80141601**, unidad **E48**, tratamiento **IVA16**.
4. Preparar, revisar y emitir. Repetir para proveedor receptor **2** y evidencia `DEMO-LIQ-002`.

En ambos documentos: base **4.00**, IVA **0.64**, total **4.64**. El receptor es el proveedor correspondiente; el emisor es Comercio Fácil. El comprador no debe recibir esas comisiones.

Esta prueba no realiza transferencias a proveedores ni calcula retenciones fiscales. El importe de comisión no representa por sí solo la liquidación definitiva del negocio real.

## Caso C: PPD y dos parcialidades, pedido 2

El pedido contiene un rastrillo, está en proceso y tiene un pago contra entrega pendiente, por **118.32**.

1. Entrar como Raúl a `/vendedor/facturacion?pedido_id=2`.
2. Elegir su emisor, **PPD** y forma **99**. Preparar y emitir el ingreso.
3. En su detalle, abrir **Operaciones del emisor** y elegir **Registrar cobro y preparar complemento**.
4. Importe **59.16**, referencia `DEMO-PARCIAL-1`, fecha y hora actual con zona, forma 03. Preparar y emitir el REP.
5. Repetir con importe **59.16** y referencia `DEMO-PARCIAL-2`.

| Movimiento | Saldo anterior | Recibido | Saldo restante | Total CFDI P |
|---|---:|---:|---:|---:|
| Parcialidad 1 | 118.32 | 59.16 | **59.16** | 0.00 |
| Parcialidad 2 | 59.16 | 59.16 | **0.00** | 0.00 |

La fecha debe ser real del momento de la prueba y no futura. El libro de cobros fiscales y el estado del pago comercial son registros diferentes: esta prueba del REP no aprueba automáticamente el pago comercial.

## Caso D: devolución total, pedido 3

1. Como Raúl, preparar y emitir primero el ingreso PUE del pedido 3 por **118.32**, forma 03.
2. Cambiar a `admin@example.test`: en **Pedidos**, abrir el detalle de #3. Registrar el reembolso total con referencia `DEMO-REEMB-003`. En este entorno sólo se registra dinero ficticio.
3. Volver a la cuenta de Raúl y a la factura, abrir **Operaciones del emisor**, elegir **Devolución total o sustitución**, tipo **Devolución total con reembolso registrado**.
4. Forma 03, evidencia `DEMO-DEV-003`. Preparar y emitir: se espera un egreso **E de 118.32**, con relación 01 al UUID del ingreso.
5. Opcional: en el egreso solicitar cancelación, motivo **02**, evidencia `DEMO-CANCEL-003`. Debe quedar **Cancelada** y ofrecer un acuse simulado con su mismo RFC y UUID.

El pedido 3 está entregado; registrar el reembolso no repone automáticamente existencias de mercancía entregada. La devolución parcial sigue pendiente de desarrollo.

## Controles y registro de incidencias

| Comprobación | Resultado esperado |
|---|---|
| RFC mal formado al guardar perfil | Se rechaza con validación. |
| Comprador ajeno | No ve estos comprobantes. |
| Gabriel intenta gestionar documentos de Raúl | Acceso denegado. |
| Emisión repetida | Se conserva el documento y UUID existentes. |
| REP de más que el saldo | Se rechaza sin generar otro cobro/comprobante. |
| Egreso antes del reembolso | Se rechaza. |
| Retenciones/global/parcial | Continúan pendientes; no deben presentarse como funciones aprobadas. |

Anotar: caso, rol, pedido, acción, esperado, observado y captura. La evidencia y claves exclusivamente de simulación se conservan dentro de `.audit/facturacion/demo/<base-aislada>/`. No son credenciales productivas.

El simulador devuelve XML, PDF y acuse ficticios para ensayar la interfaz. La aceptación contra el sandbox real es una prueba distinta y tiene su propia [evidencia](sandbox-real-2026-11-17.md).

## Verificación de preparación del 18-11-2026

El recorrido del caso se ejecutó con inicio de sesión real de las cinco cuentas, pantallas de comprador/administración y nueve comprobantes simulados: dos ingresos de mercancía del pedido 1, dos comisiones, un ingreso PPD y dos REP, y el ingreso/egreso del pedido 3. Se verificaron importes, rechazo de cobro excesivo, permisos, XML/PDF y cancelación con acuse simulado.

Pasaron las 85 pruebas existentes de interfaz, lint y compilación. La guía PDF de tres páginas y los nueve PDF de ejemplo se abrieron y revisaron. La evidencia del recorrido está en `.audit/facturacion/demo/mxfacil_audit_ui_a4c51c2bfc18/verificacion/resultado.json`.

El reembolso comercial corresponde a administración; el proveedor prepara su egreso después. Cada nueva sesión de la demo comienza con tres pedidos y cero comprobantes, lista para que se realice el ensayo manual. El ensayo automático opcional se ejecuta con `npm --prefix backend run facturacion:demo:verificar` sobre una sesión recién iniciada; completa y modifica únicamente sus datos ficticios, por lo que para repetirlo se debe reiniciar la demo desde cero.
