# Entrega técnica de facturación

Fecha: 16-11-2026. Se implementó el módulo dentro del repositorio existente; no se desplegó, no se aplicaron migraciones a la base comercial ni se emitieron CFDI reales. El propietario no tiene contratado un PAC. **La integración fiscal externa permanece pendiente de validación; esta entrega no certifica cumplimiento ni disponibilidad comercial.**

Actualización del 17-11-2026: se configuró la instalación local, se migró su esquema con respaldo y restauración previos y se habilitó la organización de Comercio Fácil en Test. La [aceptación contra el sandbox real](sandbox-real-2026-11-17.md) produjo seis comprobantes de prueba con XML/PDF y confirmó idempotencia. Se corrigió el cotejo de RFC/UUID del acuse; el sandbox devolvió un archivo ajeno y su aceptación individual quedó pendiente. No se habilitó producción ni se cargaron CSD reales.

## Funcionalidades implementadas

- Multiemisor: proveedor → comprador por mercancía; plataforma → proveedor por comisión. Organización, ambiente, serie y secreto independientes; permisos de comprador/vendedor/admin en servidor.
- Perfiles fiscales cifrados con RFC/CP/régimen/uso y catálogo SAT oficial revisado el 16-11-2026. No se afirma validación de inscripción al SAT al guardar.
- Clasificación por SKU, IVA16/0/exento/no objeto, precios fiscales optativos para nuevos pedidos y conservación de clasificación en cada partida. El cálculo antiguo se conserva hasta activación; no se reinterpretan cobros históricos.
- Preparación revisable de ingresos, PUE pagado y PPD autorizado, separación de pedidos multivendedor y comisión con evidencia de liquidación.
- REP con referencia única, saldo reservado, parcialidad y bases proporcionales; E por devolución total después de reembolso; sustitución de ingreso del mismo RFC receptor.
- Adaptador HTTP real basado en la API oficial Facturapi, validación de organización/CSD reportados, persistencia antes del POST, reconciliación por ID externo y protección contra reemisión incierta.
- Cancelación explícita por motivos 01/02/03, estados pendientes/rechazados/aceptados y recuperación de acuse; sin cancelación local por temporizador.
- XML cotejado antes de confirmar, PDF/acuse cifrados, hashes, descarga autenticada, correo opcional por el proveedor y eventos de auditoría sin secretos.
- Interfaz integrada, búsqueda/paginación, historial, revisión de conceptos/impuestos/receptor, advertencia de pruebas y monto real del REP separado de su total cero.
- Migración aditiva, worker separado, pruebas unitarias/HTTP/MySQL/navegador y manual de puesta en marcha/recuperación.

## Mapa de archivos

| Área | Archivos nuevos o modificados |
|---|---|
| Persistencia | `backend/migrations/015_facturacion.sql`, `backend/db/init.sql` |
| Dominio y seguridad | `backend/src/services/facturacion/domain.js`, `vault.js`, `xml.js`, `catalogos-sat.json` |
| Orquestación y proveedor | `backend/src/services/facturacion/service.js`, `facturapi.js`, `backend/scripts/facturacion-worker.js` |
| HTTP | `backend/src/routes/facturacion.routes.js`, `backend/src/app.js` |
| Integración comercial | `backend/src/services/facturacion/pricing.js`, `backend/src/controllers/pedido.controller.js`, `producto.controller.js`, `backend/src/services/order-state.service.js` |
| Mantenimiento | `backend/scripts/importar-catalogos-cfdi.py`, `backend/.env.example`, manifiestos/locks de paquetes |
| Pantallas | `frontend/src/pages/Facturacion.jsx`, `Facturacion.css`, `frontend/src/App.jsx` |
| Accesos | `frontend/src/components/layout/MarketplaceHeader.jsx`, `Sidebar.jsx`, `frontend/src/utils/rutasVendedor.js`, `frontend/src/pages/client/PedidoDetalle.jsx` |
| Precios y descarga | `frontend/src/utils/cart.js`, `api.js`, `frontend/src/pages/client/Catalogo.jsx`, `CatalogProduct.jsx`, `CartModal.jsx`, `PedidoOperacion.jsx` |
| Pruebas | `backend/test/facturacion-domain.test.js`, `facturacion-integration.test.js`, `facturacion-fixtures.js`, `serve-facturacion.js`, `helpers.js`; `frontend/src/tests/facturacion.test.jsx`, `checkout.test.jsx`, `frontend/e2e/facturacion.spec.cjs`, `frontend/playwright.config.cjs`, `frontend/vitest.config.js` |
| Documentación | `README.md`, `docs/facturacion/`; `.gitignore` deja de ignorar `docs` para conservar la documentación |

Se conservaron los cambios previos del usuario en `.gitignore` y los archivos de `output`/`qa`. La actualización compatible de dependencias corrigió las alertas detectadas por npm audit. No se crearon commits ni se publicaron cambios.

## Alcance aún no implementado o no validado

| Pendiente | Consecuencia / cierre necesario |
|---|---|
| Contratación de producción y multiemisor real | La organización Test de Comercio Fácil fue validada en red. Faltan plan productivo, organizaciones/llaves de cada proveedor y la validación entre RFC. |
| CSD, manifiesto, datos exactos y facultades por RFC | El código consulta metadatos; no se probó firma real, rechazo por identidad, revocación ni lista SAT. |
| Retenciones y obligaciones de intermediación | El cálculo decimal tiene primitivas de retención, pero **no hay flujo de retenciones de plataforma ni comprobante de retenciones**. El motor no determina su obligación legal. Resolver antes de admitir operaciones sujetas. |
| Globales/público en general | No hay agrupación de tickets ni sustitución de global por nominativa. RFC genéricos y motivo 04 se rechazan. Definir e implementar proceso o control externo autorizado antes de ese tipo de venta. |
| Anticipos, monedas extranjeras, exportación, IEPS, frontera y complementos específicos | No habilitados. Se rechaza la forma 30 y claves que el catálogo identifica con complemento; eso no detecta por sí solo todos los supuestos especiales. |
| Devoluciones parciales, descuentos posteriores, ajustes de ingresos con REP | No existe una operación comercial de reembolso parcial en el proyecto. Solo E total tras reembolso completo; ampliar primero el libro comercial y su evidencia. |
| Sustituir REP cancelado / egreso o cambiar RFC receptor | Bloqueo conservador; necesita flujo adicional, no edición de XML ni liberación automática de dinero. |
| Pedidos históricos o pruebas del piloto con impuestos incorrectos | Se bloquean si no concilian; revisión comercial/fiscal independiente, sin alterar importes para timbrar. |
| Facturación de membresía Pro y transporte propio | Pro sigue siendo un pago de prueba. Flete del transportista se mantiene separado; analizar al obligado de Carta Porte. No se factura por la plataforma sin operación propia. |
| Forma efectiva de cobro y liquidación | Selección con evidencia por el operador; no se verifica bancariamente la referencia ni se deduce subtipo de tarjeta. No hay conciliación automática de liquidaciones a proveedores. |
| Consulta SAT y sellos independientes | Estado consultado en el integrador; cotejo local no es XSD completo ni validación criptográfica. Verificación SAT manual y revisión independiente de XML/sellos pendientes. |
| Producción y operación sostenida | Sin despliegue, prueba de carga, SLA propio, monitor externo, ensayo de respaldo comercial ni rotación automatizada de clave. La bitácora de DB no es WORM. |

Los flags de revisión fiscal y autorización son bloqueos operativos, no una conclusión legal. Activarlos no implementa los casos excluidos. En particular, una plataforma que cobre por cuenta de proveedores personas físicas debe resolver sus obligaciones aplicables antes de operar; no se presume que estén cubiertas por el CFDI de comisión.

## Siguiente paso concreto

Ver la [guía para completar las funciones pendientes y la aceptación por RFC](completar-funciones-y-aceptacion.md), actualizada con el modelo de persona moral y proveedores personas físicas confirmado el 18-11-2026.

Completar los datos fiscales, CSD, manifiestos y organizaciones por emisor según [operación](operacion.md), y entregar al responsable fiscal el modelo de intermediación y catálogo de productos. La aceptación del sandbox de Comercio Fácil ya se ejecutó con las limitaciones documentadas; falta extenderla a los RFC de los proveedores y validar un acuse individual correcto. Las llaves y CSD se cargan en el gestor/portal correspondiente, no en el chat. Resolver los casos comerciales pendientes antes de solicitar la habilitación productiva.
