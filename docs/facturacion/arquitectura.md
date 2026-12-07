# Auditoría y arquitectura de facturación

16-11-2026. Se examinó el inventario del repositorio, esquemas/migraciones, app y servidor, autenticación/CSRF, controladores de catálogo/proveedores/pedidos/pagos, conciliación/reservas, membresía, navegación, carrito, detalle de compras, pruebas y documentación del piloto antes de implementar.

## Diagnóstico

- Monorepo: Node 24 disponible; Express 4 CommonJS + mysql2, MySQL/InnoDB sin ORM; React 19/Vite 8. Migraciones SQL manuales y esquema inicial. No hay módulo CFDI previo.
- JWT verificado en servidor contra usuario vigente; roles admin/vendedor/cliente; CSRF en mutaciones, Helmet, CORS y límites. Se reutilizan. El frontend no concede permisos fiscales.
- Marketplace multiusuario/proveedor, con compras de vendedores como clientes. No existe empresa jurídica que pueda inferirse del rol admin. `proveedor.rfc` y aprobación comercial no equivalen a alta fiscal ni CSD válido.
- Pedido guarda proveedor, precio público, precio base, IVA y comisión, pero no claves SAT ni clasificación. Checkout aplica 16% universal y margen 2%; existen pedidos históricos no aptos para conversión automática.
- Pago único por pedido, conciliación Stripe/PayPal/MP, cobro manual y reembolso total. No hay libro previo de parcialidades. Membresía Pro está limitada a pagos de prueba.
- Flete a transportista y comisión no son intercambiables con venta de mercancía. Los términos y privacidad describen una demostración; su revisión comercial sigue pendiente.
- Imágenes en `/uploads`, sin archivo fiscal privado ni correo general. XML/PDF fiscales deben tener permisos independientes y no usar ese directorio.
- Pruebas existentes usan MySQL local aislado 3318. Cambios previos del usuario en `.gitignore`, `output` y `qa` se conservan.

## Diseño

Un emisor por proveedor y un emisor plataforma independiente, con ambiente y referencia de secreto por organización. No se almacenan claves privadas/CSD; el titular los configura en Facturapi. Un admin registra la configuración fiscal; un vendedor consulta y opera solamente sus emisores. Receptores nominativos tienen perfil propio, sin afirmar validación SAT por guardar datos.

La factura tiene una instantánea cifrada de emisor/receptor/conceptos/impuestos, folio interno, origen de negocio y clave única. Documentos I por proveedor/pedido, I de comisión al proveedor, E de devolución total y P asociados a I PPD. Claves únicas más bloqueos InnoDB serializan concurrencia y saldos. Solicitudes y resultados se registran sin secretos. XML y PDF se conservan cifrados con hash y acceso autenticado.

Estados: preparación, pendiente, verificación, timbrada, prueba, cancelación pendiente, cancelada, error. `prueba` nunca se anuncia como CFDI fiscal válido. El cambio a timbrada exige respuesta válida y XML consistente almacenado. Un PDF fallido no provoca reemisión. No se llama a red dentro de una transacción larga: se persiste una operación antes del POST, se reclama con exclusión y se concilia tras caída. Una operación incierta nunca se reintenta con clave nueva automáticamente.

Los cambios de pedido/pago no cancelan CFDI. Las emisiones pendientes revisan nuevamente el origen. Los documentos ya emitidos conservan su contenido; devolución y cancelación son operaciones explícitas con evidencia. Para PPD el libro fiscal registra cobros documentados y reserva importes antes de crear REP; las reservas inciertas no se liberan por timeout.

La lógica de cálculo/validación es independiente del adaptador HTTP. El proveedor genera XML, XSLT, firma, timbre y PDF. La verificación local del XML es de estructura/identidad/contenido; no sustituye validación criptográfica ni consulta SAT.

## Etapas verificables

1. Investigación y diagnóstico; confirmar titularidad y pagador de comisión (confirmado: proveedor).
2. Migración aditiva, catálogos verificables, validación, aritmética decimal, cifrado y adaptador.
3. Servicios transaccionales, API, recuperación y UI integrada.
4. Pruebas unitarias, HTTP con MySQL, contratos simulados del proveedor y UI; regresión y build.
5. Manual operativo, evidencia y lista explícita de pruebas externas bloqueadas. Producción requiere autorización expresa, alta del PAC, validación contable y sandbox satisfactorio.
