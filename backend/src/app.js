const express      = require('express');
const cors         = require('cors');
const helmet       = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit    = require('express-rate-limit');
const path         = require('path');
const passport     = require('./config/passport');
const sanitize     = require('./middlewares/sanitize');
const { addResponseIntegrity } = require('./middlewares/integrity');
const { csrfProtect, csrfTokenHandler } = require('./middlewares/csrf');

const authRoutes      = require('./routes/auth.routes');
const oauthRoutes     = require('./routes/oauth.routes');
const usuarioRoutes   = require('./routes/usuario.routes');
const direccionRoutes = require('./routes/direccion.routes');
const proveedorRoutes = require('./routes/proveedor.routes');
const categoriaRoutes = require('./routes/categorias.routes');
const productoRoutes  = require('./routes/producto.routes');
const inventarioRoutes= require('./routes/inventario.routes');
const pedidoRoutes    = require('./routes/pedido.routes');
const pagoRoutes      = require('./routes/pago.routes');
const envioRoutes     = require('./routes/envio.routes');

const app = express();

// Confiar en el proxy de Railway para leer la IP real del cliente
app.set('trust proxy', 1);

// Stripe webhook necesita raw body antes del json parser
app.post(
  '/api/pagos/stripe/webhook',
  express.raw({ type: 'application/json' }),
  require('./utils/async-route')(require('./controllers/pago.controller').handleStripeWebhook)
);

// 1. ENCABEZADOS DE SEGURIDAD (Helmet)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc:  ["'self'"],
      scriptSrc:   [
        "'self'",
        'https://js.stripe.com',
        'https://www.paypal.com',
        'https://www.paypalobjects.com',
        'https://sdk.mercadopago.com',
      ],
      styleSrc:    ["'self'", "'unsafe-inline'"],
      imgSrc:      ["'self'", 'data:', 'https:'],
      connectSrc:  [
        "'self'",
        'https://api.stripe.com',
        'https://www.paypal.com',
        'https://api-m.paypal.com',
        'https://api-m.sandbox.paypal.com',
        'https://api.mercadopago.com',
      ],
      frameSrc:    [
        "'self'",
        'https://js.stripe.com',
        'https://hooks.stripe.com',
        'https://www.paypal.com',
        'https://www.sandbox.paypal.com',
      ],
      objectSrc:   ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
  frameguard:    { action: 'sameorigin' },
  xssFilter:     true,
  hsts:          { maxAge: 31536000, includeSubDomains: true, preload: true },
  referrerPolicy:{ policy: 'strict-origin-when-cross-origin' },
  noSniff:       true,
}));

app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com" "https://www.paypal.com")');
  next();
});

// 2. CORS
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s=>s.trim());
if (process.env.RAILWAY_PUBLIC_DOMAIN) allowedOrigins.push(`https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
app.use(cors((req, callback) => {
  const self = `${req.protocol}://${req.get('host')}`;
  callback(null, {
  origin: (origin, cb) => {
    // Permitir peticiones sin origin (Postman, Railway health checks, etc.)
    if (!origin || origin === self || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error('Origen no permitido por CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Data-Signature', 'X-CSRF-Token'],
  exposedHeaders: ['Content-Disposition'],
  });
}));

// 3. PARSERS
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(cookieParser(process.env.HMAC_SECRET || process.env.JWT_SECRET));

// 3b. Archivos estáticos — imágenes de productos
app.use('/uploads', (req,res,next) => { res.setHeader('Cross-Origin-Resource-Policy','cross-origin'); next(); }, express.static(path.join(__dirname, '../uploads'), {maxAge:'1d',immutable:true}));

// 4. RATE LIMITING
const isProd = process.env.NODE_ENV === 'production';
app.use('/api/', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 100 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiadas peticiones, intenta de nuevo más tarde' },
}));
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 10 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados intentos de inicio de sesión, espera 15 minutos' },
}));
app.use('/api/auth/register', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 5 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Demasiados registros desde esta IP, espera 15 minutos' },
}));

// 5. SANITIZACIÓN — Prevención XSS / inyección de código
app.use(sanitize);

// 5b. PROTECCIÓN CSRF — token HMAC-SHA256 firmado (Double-Submit Cookie)
app.get('/api/csrf-token', csrfTokenHandler);
app.use(csrfProtect);

// 6. INTEGRIDAD DE RESPUESTAS — Hash SHA-256 en X-Content-Hash
app.use(addResponseIntegrity);

// 7. PASSPORT — OAuth2 Google
app.use(passport.initialize());

// 8. ADVERTENCIA SELF-XSS
app.get('/api/console-warning.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.send(`(function(){var s1='font-size:22px;font-weight:bold;color:#c0392b;';var s2='font-size:14px;color:#333;';console.log('%c⛔ ADVERTENCIA – Self-XSS Attack',s1);console.log('%cSi alguien te pidió copiar código aquí, es un ataque Self-XSS. NO lo hagas.',s2);})();`);
});


// 9. RUTAS
app.use('/api/auth',        authRoutes);
app.use('/api/auth',        oauthRoutes);
app.use('/api/usuario',     usuarioRoutes);
app.use('/api/direcciones', direccionRoutes);
app.use('/api/proveedores', proveedorRoutes);
app.use('/api/categorias',  categoriaRoutes);
app.use('/api/productos',   productoRoutes);
app.use('/api/inventario',  inventarioRoutes);
app.use('/api/pedidos',     pedidoRoutes);
app.use('/api/pagos',       pagoRoutes);
app.use('/api/envios',      envioRoutes);
app.use('/api/envios', envioRoutes);
app.use('/api/piloto', require('./routes/piloto.routes'));
app.use('/api/membresia', require('./routes/membresia.routes'));
app.use('/api/facturacion', require('./routes/facturacion.routes'));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'mxfacil API up', timestamp: new Date().toISOString() });
});

// 10. ERROR HANDLER
app.use('/api', (req,res) => res.status(404).json({message:'Ruta no encontrada'}));
// The Railway demo serves the built frontend and API from the same origin.
if (process.env.SERVE_FRONTEND === 'true') {
  const frontend = path.resolve(__dirname, '../../frontend/dist');
  app.use(express.static(frontend));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(frontend, 'index.html'));
  });
}
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.message?.includes('CORS')) return res.status(403).json({ message: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({message:'JSON inválido'});
  if (err.type === 'entity.too.large') return res.status(413).json({message:'La solicitud es demasiado grande'});
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({message:'La imagen supera el límite de 5 MB'});
  if (['ECONNREFUSED','ETIMEDOUT','PROTOCOL_CONNECTION_LOST'].includes(err.code)) return res.status(503).json({message:'Servicio temporalmente no disponible'});
  if (err.status >= 400 && err.status < 600) return res.status(err.status).json({message:err.message});
  console.error('API error:', err.code || err.name); // Avoid logging credentials, SQL values or raw provider payloads.
  res.status(500).json({ message: 'No se pudo completar la solicitud. Intenta de nuevo.' });
});

module.exports = app;
