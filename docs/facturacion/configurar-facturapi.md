# Configurar Facturapi y los CSD de cada emisor

Guía revisada el 17-11-2026 con documentación oficial. La configuración de cuentas, llaves, CSD y Carta Manifiesto se realiza por el titular o una persona autorizada. Esta guía no significa que la cuenta o la aplicación ya estén habilitadas para emitir CFDI reales.

## 1. Identificar los emisores

| Emisor | Qué factura | Receptor |
|---|---|---|
| RFC de la persona o empresa que opera Comercio Fácil | Comisión descontada de la cobranza al proveedor | Proveedor |
| RFC de cada proveedor | Su mercancía vendida | Cliente comprador |

Crear una organización Facturapi por RFC. Usar el nombre fiscal del titular; “Comercio Fácil” puede ser únicamente el nombre comercial. El comprador que solo recibe facturas no necesita una organización emisora ni CSD para recibirlas.

Empezar con Comercio Fácil y un proveedor. Repetir después el alta para los demás proveedores, con su autorización y datos propios. Una misma organización Facturapi tiene Test y Live; en nuestra aplicación se registra cada ambiente por separado, conservando el ID de organización que corresponde al RFC.

Fuente: [Organizaciones y multi-RFC](https://docs.facturapi.io/docs/guides/organizations/).

## 2. Crear la cuenta y completar datos

Entrar al [registro oficial](https://www.facturapi.io/register) y crear la primera organización. Desde el [dashboard](https://dashboard.facturapi.io/) se administran las siguientes organizaciones.

En cada organización, abrir **Configuración > Datos fiscales**. Capturar RFC, nombre o razón social fiscal, régimen y domicilio/código postal según los datos fiscales del emisor. Usar esos mismos valores al registrar el emisor en Comercio Fácil: el sistema los compara con Facturapi.

La API en **Test no requiere una suscripción de pago** y sus documentos no se envían al SAT. Puede iniciarse la conexión de pruebas mientras se tramitan los CSD; el CSD es necesario para timbrar en Live. Fuente: [ambientes y llaves](https://docs.facturapi.io/docs/getting-started/concepts/).

## 3. Conseguir el CSD de cada RFC

Si el titular ya cuenta con un CSD vigente y sus archivos/contraseña, revisar que pertenezca a ese RFC. Si necesita solicitarlo, el titular o su responsable autorizado debe:

1. Contar con e.firma vigente del emisor.
2. Abrir [Certifica del SAT](https://portalsat.plataforma.sat.gob.mx/certifica/) y seleccionar **Solicitud de Certificados de Sello Digital (CSD)**.
3. Proporcionar el certificado de e.firma, capturar la información requerida y definir una contraseña para la llave privada del nuevo CSD.
4. Generar las claves y firmar la solicitud con la e.firma. Conservar la llave privada del CSD y el archivo de solicitud `.sdg`.
5. Entrar a [CertiSAT](https://portalsat.plataforma.sat.gob.mx/certisat/), seleccionar **Envío de solicitud de certificados de sello digital** y enviar el `.sdg`.
6. Conservar el acuse, consultar el resultado y descargar el certificado `.cer` del CSD cuando sea expedido.

El resultado que se utilizará para facturar es el conjunto **CSD `.cer` + CSD `.key` + contraseña de esa llave**. Los archivos de e.firma también tienen extensiones `.cer` y `.key`, pero corresponden a otra credencial; identificarlos por su finalidad y titular.

Fuente: [SAT, Anexo 2 de la RMF 2026, ficha 41/CFF](https://sat.gob.mx/minisitio/NormatividadRMFyRGCE/documentos2026/rmf/compiladas/Compilado_Segunda_Modificacion_Anexo2_RMF2026-01102026.pdf).

## 4. Cargar certificados y preparar la operación real

Seleccionar la organización correcta en Facturapi y abrir **Configuración > Certificados**. Cargar el `.cer`, el `.key` y la contraseña del **CSD** de ese RFC. Revisar el resultado y la vigencia mostrados por Facturapi. Repetir para cada emisor.

Para operar en Live, Facturapi también requiere suscripción activa y Carta Manifiesto firmada. La suscripción se administra en **Cuenta > Suscripción**. El titular o representante autorizado firma en **Configuración > Firma de Carta Manifiesto**, o en el [portal oficial del manifiesto](https://www.facturapi.io/manifiesto). Ese trámite sí usa la **e.firma** del emisor. Conservar el comprobante de firma.

El backend de Comercio Fácil no recibe los archivos privados de CSD ni de e.firma. No enviar certificados privados, contraseñas o llaves API por chat, ni guardarlos en el repositorio.

Fuente: [configuración inicial oficial de Facturapi](https://docs.facturapi.io/docs/getting-started/organization-onboarding/).

## 5. Conectar las llaves de Test al backend

En el [Centro de Integración / Llaves API](https://dashboard.facturapi.io/integration/apikeys), seleccionar la organización correspondiente y obtener su **Test Secret Key**, que empieza por `sk_test_`. Repetir para cada RFC. Esta aplicación utiliza llaves de organización; no acepta `sk_user_`.

Guardar cada llave en privado dentro de `backend/.env` local o en el gestor de secretos del servidor. Ejemplo de nombres; reemplazar los valores de ejemplo localmente:

```dotenv
BILLING_KEY_PLATAFORMA_TEST=REEMPLAZAR_POR_LLAVE_TEST_DE_COMERCIO_FACIL
BILLING_KEY_PROVEEDOR_1_TEST=REEMPLAZAR_POR_LLAVE_TEST_DEL_PROVEEDOR
BILLING_PRODUCTION_AUTHORIZED=false
BILLING_FISCAL_REVIEW_APPROVED=false
```

El `1` es un ejemplo; elegir una referencia clara para el proveedor real. Mantener los demás valores de configuración existentes. Las llaves se guardan exclusivamente en el backend, nunca como variables `VITE_`.

También se requiere la migración `015_facturacion.sql` y una `BILLING_ENCRYPTION_KEY` de 64 caracteres hexadecimales. Si esa clave ya existe, conservarla: reemplazarla directamente impediría descifrar datos existentes. La preparación de la base y la clave se explica en [operación](operacion.md). No ejecutar `backend/db/init.sql` sobre una base existente.

Reiniciar el backend después de guardar las variables. Fuente para la ubicación y uso de llaves: [inicio rápido de Facturapi](https://docs.facturapi.io/docs/quickstart/).

Para MySQL local con Docker, `MYSQL_LOCAL_PORT` determina el puerto publicado. Si el puerto predeterminado `3307` está ocupado por otro proyecto, usar un puerto libre como `3318` y configurar también `DB_PORT=3318` y `DB_HOST=127.0.0.1` para el backend que se ejecuta fuera de Docker. No cambiar el puerto interno `3306` del servicio MySQL.

El ID de organización es distinto de la llave secreta y del RFC. La consulta autenticada **GET `https://www.facturapi.io/v2/organizations/me`**, con la llave de organización, devuelve su campo `id`. Si no se encuentra el ID en el portal, puede obtenerse con esta consulta de lectura; no crea facturas. No usar `me` como valor del ID en el formulario de Comercio Fácil. Fuente: [referencia de organizaciones](https://docs.facturapi.io/api-es/).

## 6. Registrar cada emisor en Comercio Fácil

Entrar como administrador a `/admin/facturacion` y abrir **Configuración fiscal de administración**.

| Campo | Comercio Fácil | Proveedor |
|---|---|---|
| Tipo de emisor | Comercio Fácil · comisiones | Proveedor de mercancía |
| ID de proveedor | No aplica | ID real del proveedor en Comercio Fácil |
| RFC, razón social, régimen, CP | Los de su organización | Los de la organización del proveedor |
| Serie | Por ejemplo `COMTEST` | Por ejemplo `VENTATEST` |
| Ambiente | Pruebas | Pruebas |
| ID de organización Facturapi | ID de su organización | ID de la organización del proveedor |
| Nombre de variable del secreto | `BILLING_KEY_PLATAFORMA_TEST` | El nombre elegido, p. ej. `BILLING_KEY_PROVEEDOR_1_TEST` |

En **Nombre de variable del secreto** se escribe el nombre de la variable, no el valor `sk_test_...`.

Pulsar **Registrar emisor deshabilitado** y luego **Verificar y habilitar**. Esta acción consulta Facturapi y compara ID de organización, RFC, nombre, régimen y CP; no emite una factura. Si falla la comparación, corregir los datos de configuración del RFC correcto, sin reutilizar la llave de otro emisor.

## 7. Validar las pruebas antes de Live

Primero comprobar que ambos emisores se habilitan en Pruebas. Después, con catálogo y perfiles fiscales preparados en una instalación de pruebas, validar una venta del proveedor al cliente y una comisión de Comercio Fácil al proveedor. Revisar emisor, receptor, importes, XML/PDF y que los documentos estén identificados como pruebas.

Cargar CSD y habilitar una organización en Facturapi no activa por sí solo la facturación real de esta aplicación. El cambio a Live requiere las pruebas con la cuenta real, la revisión fiscal del alcance y autorización para activarlo. Consultar las [limitaciones de la entrega](entrega.md), especialmente retenciones de plataformas y facturación global, antes de la operación comercial.
