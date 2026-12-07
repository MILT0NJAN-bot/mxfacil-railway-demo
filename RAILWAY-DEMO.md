# Preparación de la copia para Railway

Esta carpeta es una copia independiente del proyecto para una demostración. No contiene los archivos `.env` ni los datos de la base local. El despliegue utiliza un servicio de aplicación (frontend y API bajo un mismo dominio) y otro de MySQL.

## Crear el proyecto

1. Publicar esta copia en un repositorio nuevo o utilizar Railway CLI con esta carpeta. No conectar el repositorio original si se desea mantenerlo intacto.
2. Crear un proyecto de Railway y añadir MySQL. Mantener la base dentro de la red privada.
3. Añadir un servicio de aplicación desde la copia. La raíz es `/` y el archivo `Dockerfile` instala las dependencias, compila Vite e inicia el servidor. No reutilizar comandos de compilación o inicio personalizados del servicio que falló; eliminarlos en Settings.
4. Crear las siguientes variables en el servicio de aplicación, usando referencias al servicio MySQL. Si el servicio no se llama `MySQL`, sustituir ese nombre en las referencias:

```text
DB_HOST=${{MySQL.MYSQLHOST}}
DB_PORT=${{MySQL.MYSQLPORT}}
DB_USER=${{MySQL.MYSQLUSER}}
DB_PASS=${{MySQL.MYSQLPASSWORD}}
DB_NAME=${{MySQL.MYSQLDATABASE}}
```

Crear también valores nuevos y privados para `JWT_SECRET`, `HMAC_SECRET`, `CSRF_SECRET` y `ENCRYPTION_KEY`; cada uno debe tener 64 caracteres hexadecimales aleatorios. Se puede generar cada valor con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. No usar claves del repositorio local ni publicarlas en Git.

5. Generar el dominio público HTTPS en Settings > Networking. El servidor permite automáticamente el dominio `RAILWAY_PUBLIC_DOMAIN`. Si se añade un dominio propio, configurar `ALLOWED_ORIGINS` con su URL HTTPS completa. El cliente usa el mismo dominio y no necesita `VITE_API_URL`.
6. Inicializar una base MySQL **nueva y vacía** una única vez desde el entorno del servicio: `node scripts/railway-inicializar.js`, por ejemplo mediante el comando de predespliegue de Railway. Quitar el comando después del primer despliegue. El script se niega a actuar si encuentra tablas; no está diseñado para migrar una base existente. Una falla de inicialización puede requerir revisar las tablas creadas antes de volver a intentarlo.
7. La base nueva no incluye las cuentas ni los productos locales de demostración. Crear cuentas y productos ficticios en la copia publicada; no importar datos personales sin revisión.

## Pagos, archivos y alcance

- La interfaz de pago Stripe necesita `VITE_STRIPE_PUBLIC_KEY` como variable de compilación de Docker y `STRIPE_SECRET_KEY` de prueba en el servicio. Comprobar que la compilación reciba la variable pública y usar solo claves `pk_test_` y `sk_test_`. Sin ellas no se debe presentar el pago como funcional.
- Las fotos cargadas se guardan en `backend/uploads`. El disco del contenedor no es permanente: configurar almacenamiento persistente para `/app/backend/uploads` o usar almacenamiento externo antes de confiar en ellas. El almacenamiento MySQL tiene sus propias necesidades de persistencia y respaldo.
- `GET /api/health` comprueba que el proceso responde; no confirma que la base ni las pasarelas estén configuradas. Probar registro, acceso, catálogo y pedidos antes de compartir el enlace.
- La copia está preparada para pruebas, no se ha verificado un despliegue real. No incluye protección de compra ni liberación de pagos reales.
