// Vista previa en loopback. Solo se copian credenciales de pasarelas de prueba.
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('dotenv');
const mysql = require('mysql2/promise');
const { testEnvironment, seed } = require('./helpers');
const [modeOrDatabase, previewDatabase] = process.argv.slice(2);
const localPreview = modeOrDatabase === '--local-preview';
const existing = localPreview ? previewDatabase : modeOrDatabase;
const previewName = /^mxfacil_audit_ui_[a-f0-9]{12}$/;
const host = localPreview ? '::1' : '127.0.0.1';
const apiUrl = localPreview ? 'http://[::1]:3001' : 'http://127.0.0.1:3001';
const archivo = path.join(__dirname,'../.env');
const config = fs.existsSync(archivo) ? parse(fs.readFileSync(archivo)) : {};
testEnvironment('mxfacil_audit_ui');
process.env.DB_HOST = host;
process.env.BACKEND_URL = apiUrl;
process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174';
process.env.FRONTEND_URL = localPreview ? 'http://127.0.0.1:5174' : 'http://127.0.0.1:5173';
for (const name of ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','PAYPAL_CLIENT_ID','PAYPAL_CLIENT_SECRET',
  'MERCADOPAGO_ACCESS_TOKEN','MERCADOPAGO_WEBHOOK_SECRET','GOOGLE_CLIENT_ID']) {
  delete process.env[name];
}
if (/^sk_test_/.test(config.STRIPE_SECRET_KEY || '')) {
  process.env.STRIPE_SECRET_KEY = config.STRIPE_SECRET_KEY;
  if (config.STRIPE_WEBHOOK_SECRET) process.env.STRIPE_WEBHOOK_SECRET = config.STRIPE_WEBHOOK_SECRET;
}
if (config.PAYPAL_ENV === 'sandbox' && config.PAYPAL_CLIENT_ID && config.PAYPAL_CLIENT_SECRET) {
  process.env.PAYPAL_CLIENT_ID = config.PAYPAL_CLIENT_ID;
  process.env.PAYPAL_CLIENT_SECRET = config.PAYPAL_CLIENT_SECRET;
}
if (config.MERCADOPAGO_ENV === 'sandbox' && /^TEST-/.test(config.MERCADOPAGO_ACCESS_TOKEN || '') &&
    config.MERCADOPAGO_WEBHOOK_SECRET && /^https:\/\//.test(config.BACKEND_URL || '') &&
    /^https:\/\//.test(config.FRONTEND_URL || '')) {
  for (const name of ['MERCADOPAGO_ACCESS_TOKEN','MERCADOPAGO_WEBHOOK_SECRET','MERCADOPAGO_ENV','BACKEND_URL','FRONTEND_URL']) {
    process.env[name] = config[name];
  }
}
if (existing && !previewName.test(existing)) {
  throw new Error('Solo se admite una base de vista previa local');
}

async function prepareLocalPreview() {
  // The local database and its encryption keys must survive restarts together.
  const stateFile = path.resolve(__dirname, '../../.audit/local-preview.json');
  const secretNames = ['JWT_SECRET', 'HMAC_SECRET', 'CSRF_SECRET', 'ENCRYPTION_KEY', 'BILLING_ENCRYPTION_KEY'];
  const conn = await mysql.createConnection({
    host, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASS,
  });
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('mxfacil_local_preview_startup', 30) AS acquired");
    if (lock.acquired !== 1) throw new Error('Otra instancia esta preparando la base local');

    let state;
    try {
      state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (!previewName.test(state?.database || '') ||
        !secretNames.every(name => /^[a-f0-9]{64}$/.test(state.secrets?.[name] || ''))) {
        throw new Error('Configuracion persistente de la vista previa invalida');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    if (state && existing && existing !== state.database) {
      throw new Error('La vista previa ya tiene una base persistente configurada');
    }
    const database = state?.database || existing || process.env.DB_NAME;
    process.env.DB_NAME = database;
    if (state || existing) {
      const [rows] = await conn.execute('SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?', [database]);
      if (!rows.length) throw new Error(`No existe la base local ${database}`);
    } else {
      await seed();
    }

    if (state) {
      for (const name of secretNames) process.env[name] = state.secrets[name];
    } else {
      const secrets = Object.fromEntries(secretNames.map(name => [name, process.env[name]]));
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      const pending = `${stateFile}.${database}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(pending, JSON.stringify({ database, secrets }) + '\n', { flag: 'wx', mode: 0o600 });
        fs.renameSync(pending, stateFile);
      } finally {
        fs.rmSync(pending, { force: true });
      }
    }
    console.log(`Base local persistente: ${database}`);
  } finally {
    await conn.end();
  }
}

async function prepare() {
  if (localPreview) await prepareLocalPreview();
  else if (existing) process.env.DB_NAME = existing;
  else await seed();
}

prepare().then(() => {
  require('../src/app').listen(3001, host, () => {
    require('../src/services/reservas.service').startReservationWorker();
    console.log(`Tienda de pruebas en ${apiUrl}`);
  });
}).catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
