// Aceptación optativa contra Facturapi TEST. No forma parte de npm test.
// Conserva la base aislada y la evidencia para recuperar una emisión incierta.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const assert = require('node:assert/strict');

const backend = path.resolve(__dirname, '..');
const privateRoot = path.resolve(backend, '../.audit/facturacion/sandbox-real');
const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : null;
const mode = option('--modo') || 'comision';
const defaultSecretRef = 'BILLING_KEY_PLATAFORMA_TEST';
const secretRef = option('--secreto-ref') || defaultSecretRef;
const expectedOrganization = option('--organizacion');
const expectedRfc = option('--rfc')?.trim().toUpperCase();
const configurationOnly = args.includes('--solo-verificar');
assert(['comision', 'mercancia'].includes(mode), 'Modo inválido');
assert(configurationOnly || args.includes('--permitir-emision-test'), 'Requiere --permitir-emision-test o --solo-verificar');
assert(/^BILLING_KEY_[A-Z0-9_]{1,60}$/.test(secretRef), 'Referencia de secreto inválida');
assert(secretRef === defaultSecretRef || expectedOrganization && expectedRfc,
  'Para otro emisor se requieren --organizacion y --rfc');
assert(!expectedOrganization || /^[a-zA-Z0-9_-]{1,80}$/.test(expectedOrganization), 'ID de organización inválido');
const configured = dotenv.parse(fs.readFileSync(path.join(backend, '.env')));
assert(configured[secretRef]?.startsWith('sk_test_'), 'Falta la llave TEST del emisor seleccionado');
assert(configured.BILLING_PRODUCTION_AUTHORIZED !== 'true', 'Producción debe permanecer bloqueada');
assert(configured.BILLING_FISCAL_REVIEW_APPROVED !== 'true', 'La revisión fiscal no se activa aquí');
assert(['localhost', '127.0.0.1'].includes(configured.DB_HOST), 'Requiere MySQL local');
assert(/^[a-f\d]{64}$/i.test(configured.BILLING_ENCRYPTION_KEY || ''), 'Falta el cifrado local');

Object.assign(process.env, configured, {
  NODE_ENV: 'test', DB_HOST: '127.0.0.1', DB_USER: 'root',
  DB_PASS: configured.MYSQL_ROOT_PASSWORD, DB_PASSWORD: configured.MYSQL_ROOT_PASSWORD,
  BILLING_PRODUCTION_AUTHORIZED: 'false', BILLING_FISCAL_REVIEW_APPROVED: 'false',
  BILLING_TAX_PRICING_ENABLED: 'false', BILLING_WORKER_ENABLED: 'false',
  JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  HMAC_SECRET: crypto.randomBytes(32).toString('hex'),
  CSRF_SECRET: crypto.randomBytes(32).toString('hex'),
});
for (const name of Object.keys(process.env)) {
  if (name.startsWith('BILLING_KEY_') && name !== secretRef) delete process.env[name];
}
for (const name of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'PAYPAL_CLIENT_ID',
  'PAYPAL_CLIENT_SECRET', 'MERCADOPAGO_ACCESS_TOKEN', 'MERCADOPAGO_WEBHOOK_SECRET',
  'ENVIA_API_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[name];

fs.mkdirSync(privateRoot, { recursive: true });
const resume = option('--reanudar');
const runId = crypto.randomBytes(6).toString('hex');
const statePath = resume ? path.resolve(resume) : path.join(privateRoot, `${mode}-${runId}`, 'estado.json');
assert(statePath.startsWith(privateRoot + path.sep), 'La evidencia debe permanecer en el directorio privado');
fs.mkdirSync(path.dirname(statePath), { recursive: true });
const state = resume ? JSON.parse(fs.readFileSync(statePath)) : {
  mode, runId, secretRef, database: `mxfacil_cfdi_sandbox_${runId}`, startedAt: new Date().toISOString(),
  invoices: {}, checks: {}, httpCalls: [],
};
assert(state.mode === mode && /^mxfacil_cfdi_sandbox_[a-f\d]{12}$/.test(state.database), 'Base aislada inválida');
assert((state.secretRef || defaultSecretRef) === secretRef, 'Reanudar requiere la referencia de secreto original');
state.secretRef = secretRef;
process.env.DB_NAME = state.database;
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
const evidence = (name, value) => fs.writeFileSync(path.join(path.dirname(statePath), name),
  Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
save();

// Observación de solicitudes reales: no sustituye respuestas ni registra headers.
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  if (!String(url).startsWith('https://www.facturapi.io/v2/')) return nativeFetch(url, options);
  const entry = { method: options.method || 'GET', path: new URL(url).pathname + new URL(url).search,
    startedAt: new Date().toISOString() };
  const index = state.httpCalls.push(entry);
  if (options.body) evidence(`http-${index}-solicitud.json`, JSON.parse(options.body));
  save();
  try {
    const response = await nativeFetch(url, options);
    entry.status = response.status;
    const bytes = Buffer.from(await response.clone().arrayBuffer());
    entry.bytes = bytes.length;
    entry.sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const type = response.headers.get('content-type') || '';
    const extension = type.includes('json') ? 'json' : type.includes('pdf') ? 'pdf' : type.includes('xml') ? 'xml' : 'bin';
    fs.writeFileSync(path.join(path.dirname(statePath), `http-${index}-respuesta.${extension}`), bytes);
    if (!response.ok && extension === 'json') {
      const data = JSON.parse(bytes.toString());
      entry.errorCode = data.code;
      entry.errorMessage = data.message;
    }
    save();
    return response;
  } catch (error) {
    entry.errorCode = error.cause?.code || error.code || error.name; save(); throw error;
  }
};

const { Facturapi } = require('../src/services/facturacion/facturapi');
const D = require('../src/services/facturacion/domain');
const pool = require('../src/config/db');
const app = require('../src/app');
const { BillingService } = require('../src/services/facturacion/service');
const vault = require('../src/services/facturacion/vault');
const { inspectCancellationReceipt } = require('../src/services/facturacion/xml');
const service = new BillingService();
let root, server, baseUrl, csrf;
const actor = { buyer: 1, admin: 2, supplier: 3 };
const buyer = { rfc: 'URE180429TM6', nombre: 'UNIVERSIDAD ROBOTICA ESPAÑOLA', regimen: '601', cp: '86991', uso: 'G03' };
const supplier = { rfc: 'EKU9003173C9', nombre: 'ESCUELA KEMPER URGATE', regimen: '601', cp: '42501', uso: 'G03' };

async function request(route, body, user = actor.admin, method = body ? 'POST' : 'GET') {
  const response = await nativeFetch(baseUrl + route, {
    method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf,
      Authorization: 'Bearer ' + jwt.sign({ id: user }, process.env.JWT_SECRET, { expiresIn: '1h' }) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(90000),
  });
  const data = await response.json();
  assert(response.ok, `${method} ${route}: ${response.status} ${data.code || ''} ${data.message || ''}`);
  return data;
}

async function makeOrder(label, paid = true) {
  state.orders ||= {};
  if (state.orders[label]) return state.orders[label];
  const [order] = await pool.execute(`INSERT INTO pedido
    (usuario_id,direccion_id,estado,total,subtotal,iva,comision) VALUES (1,1,?,118.32,102,16.32,2)`,
  [paid ? 'entregado' : 'en_proceso']);
  await pool.execute(`INSERT INTO pedido_item
    (pedido_id,producto_id,cantidad,precio_unitario,precio_base_unitario,proveedor_id,iva_linea)
    VALUES (?,1,1,102,100,1,16.32)`, [order.insertId]);
  await pool.execute(`INSERT INTO pago (pedido_id,metodo,monto,estado,referencia) VALUES (?,?,118.32,?,?)`,
    [order.insertId, paid ? 'transferencia' : 'contra_entrega', paid ? 'aprobado' : 'pendiente', `SANDBOX-SIN-COBRO-${state.runId}-${label}`]);
  state.orders[label] = order.insertId; save(); return order.insertId;
}

async function emit(label, prepared) {
  state.invoices[label] ||= { id: prepared.id };
  save();
  let detail = await request(`/facturas/${prepared.id}/emitir`, {});
  for (let attempt = 0; detail.estado !== 'prueba' && attempt < 4; attempt++) {
    if (detail.estado === 'error') break;
    await new Promise(resolve => setTimeout(resolve, 1200));
    detail = await request(`/facturas/${prepared.id}/conciliar`, {});
  }
  evidence(`${label}-detalle.json`, detail);
  state.invoices[label] = { id: detail.id, uuid: detail.uuid, estado: detail.estado,
    tipo: detail.tipo, total: detail.total, error: detail.error_codigo };
  save();
  assert.equal(detail.estado, 'prueba', `${label}: ${detail.estado} ${detail.error_codigo || ''}`);
  assert(D.UUID.test(detail.uuid), 'Falta UUID');
  assert.equal(detail.validacion_sat, false, 'No debe afirmar validación fiscal del SAT');
  for (const format of ['xml', 'pdf']) {
    if (!detail.archivos.some(file => file.formato === format)) detail = await request(`/facturas/${detail.id}/conciliar`, {});
    const file = await service.download({ id: actor.admin, rol: 'admin' }, detail.id, format);
    const bytes = file.bytes;
    assert(file.filename.startsWith('PRUEBA-'), 'La descarga debe identificarse como prueba');
    if (format === 'pdf') assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    evidence(`${label}.${format}`, bytes);
  }
  state.checks[label] = { uuid: detail.uuid, xml: true, pdf: true, localState: 'prueba' }; save();
  console.log(JSON.stringify({ step: label, state: detail.estado, uuid: detail.uuid, total: detail.total }));
  return detail;
}

async function income(label, paid = true) {
  if (state.checks[label]) return request(`/facturas/${state.invoices[label].id}`);
  const orderId = await makeOrder(label, paid);
  const prepared = await request('/facturas', { pedido_id: orderId, emisor_id: state.issuerId,
    metodo: paid ? 'PUE' : 'PPD', forma: paid ? '03' : '99',
    ...(mode === 'comision' ? { proveedor_id: 1, evidencia: `SANDBOX: liquidación sintética ${state.runId}, no representa dinero recibido`,
      concepto: { clave_producto: '80141601', clave_unidad: 'E48', tratamiento: 'IVA16' } } : {}) });
  return emit(label, prepared);
}

(async () => {
  try {
    if (expectedRfc) D.rfc(expectedRfc);
    const org = await new Facturapi({ entorno: 'test', secreto_ref: secretRef }).organization();
    if (expectedOrganization) assert.equal(org.id, expectedOrganization, 'La llave no pertenece a la organización esperada');
    if (expectedRfc) assert.equal(org.legal?.tax_id, expectedRfc, 'Facturapi reporta otro RFC: revisar organización, CSD y datos de Test');
    if (state.organizationId) assert.equal(org.id, state.organizationId, 'La organización cambió desde la ejecución original');
    if (state.issuerRfc) assert.equal(org.legal?.tax_id, state.issuerRfc, 'El RFC cambió desde la ejecución original');
    state.organizationId = org.id;
    state.issuerRfc = org.legal?.tax_id;
    state.reportedCertificate = { present: org.certificate?.has_certificate === true,
      expiresAt: org.certificate?.expires_at || null, liveReady: org.is_production_ready === true };
    save();
    if (configurationOnly) {
      if (!state.initialized) state.status = 'configuration_checked';
      state.checkedAt = new Date().toISOString(); save();
      console.log(JSON.stringify({status:'configuration_checked',secretRef,organizationId:state.organizationId,
        rfc:state.issuerRfc,reportedCertificate:state.reportedCertificate,evidence:statePath,createdInvoices:0}));
      return;
    }
    root = await mysql.createConnection({ host: '127.0.0.1', port: Number(configured.DB_PORT),
      user: 'root', password: configured.MYSQL_ROOT_PASSWORD, multipleStatements: true, connectTimeout: 5000 });
    if (!state.initialized) {
      const [[already]] = await root.query('SELECT COUNT(*) AS total FROM information_schema.schemata WHERE schema_name=?', [state.database]);
      assert.equal(Number(already.total), 0, 'No reutilizar una base ajena');
      await root.query(`CREATE DATABASE \`${state.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE \`${state.database}\`;`);
      const schema = fs.readFileSync(path.join(backend, 'db/init.sql'), 'utf8')
        .replace(/DROP DATABASE[^;]*;/g, '').replace(/CREATE DATABASE[^;]*;/g, '').replace(/USE mxfacil;/g, '');
      assert(!/\b(?:USE|CREATE DATABASE|DROP DATABASE)\b/i.test(schema), 'DDL fuera de la base aislada');
      await root.query(schema);
      const password = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 4);
      for (const [nombre, email, rol] of [['Comprador Sandbox', 'comprador@example.test', 'cliente'],
        ['Administrador Sandbox', 'admin@example.test', 'admin'], ['Proveedor Sandbox', 'proveedor@example.test', 'vendedor']]) {
        await pool.execute('INSERT INTO usuario(nombre,email,password_hash,rol) VALUES(?,?,?,?)', [nombre, email, password, rol]);
      }
      await pool.query("INSERT INTO direccion(usuario_id,linea1,ciudad,estado,cp,es_principal) VALUES(1,'Domicilio sintético de pruebas','Ciudad de México','Ciudad de México','06010',1)");
      await pool.query("INSERT INTO proveedor(usuario_id,nombre,verificado) VALUES(3,'Proveedor Sandbox','aprobado')");
      await pool.query("INSERT INTO producto(proveedor_id,categoria_id,nombre,precio,presentacion) VALUES(1,1,'Servicio sintético para sandbox CFDI',100,'Unidad de servicio')");
      await pool.query('INSERT INTO inventario(producto_id,stock) VALUES(1,100)');
      state.initialized = true; save();
    }
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/facturacion`;
    csrf = (await (await nativeFetch(`http://127.0.0.1:${server.address().port}/api/csrf-token`)).json()).csrfToken;
    if (!state.issuerId) {
      await request('/perfil', buyer, actor.buyer, 'PUT');
      await request('/perfil', mode === 'comision' ? supplier : { ...supplier, rfc: org.legal.tax_id,
        nombre: org.legal.legal_name, regimen: org.legal.tax_system, cp: org.legal.address.zip }, actor.supplier, 'PUT');
      if (mode === 'comision') {
        await request('/emisores', { clase: 'proveedor', proveedor_id: 1, ...supplier, serie: 'RECEPTOR', entorno: 'test',
          organizacion: `receptor-no-conectado-${state.runId}`, secreto_ref: 'BILLING_KEY_RECEPTOR_NO_CONECTADO' });
      }
      const issuer = await request('/emisores', { clase: mode === 'comision' ? 'plataforma' : 'proveedor',
        ...(mode === 'mercancia' ? { proveedor_id: 1 } : {}), rfc: org.legal.tax_id, nombre: org.legal.legal_name,
        regimen: org.legal.tax_system, cp: org.legal.address.zip, serie: `S${state.runId.slice(0, 8).toUpperCase()}`,
        entorno: 'test', organizacion: org.id, secreto_ref: secretRef });
      state.issuerId = issuer.id; save();
      await request(`/emisores/${issuer.id}`, { habilitado: true }, actor.admin, 'PATCH');
      await request('/productos/1', { clave_producto: '81112101', clave_unidad: 'E48', tratamiento: 'IVA16' }, actor.admin, 'PUT');
    }
    const first = await income(mode === 'comision' ? 'comision-pue' : 'mercancia-pue');
    const postCount = () => state.httpCalls.filter(call => call.method === 'POST' && call.path === '/v2/invoices').length;
    const before = postCount();
    const duplicate = await request(`/facturas/${first.id}/emitir`, {});
    const recovered = await request(`/facturas/${first.id}/conciliar`, {});
    assert.equal(duplicate.uuid.toLowerCase(), first.uuid.toLowerCase());
    assert.equal(recovered.uuid.toLowerCase(), first.uuid.toLowerCase()); assert.equal(postCount(), before);
    state.checks.recoveryWithoutDuplicate = true;
    const provider = new Facturapi({ entorno: 'test', secreto_ref: secretRef });
    const found = await provider.find(first.id);
    assert.equal(found?.uuid?.toLowerCase(), first.uuid.toLowerCase()); state.checks.lookupByExternalId = true;
    if (!state.checks.providerIdempotency) {
      const [[row]] = await pool.execute('SELECT snapshot_cifrado FROM fiscal_factura WHERE id=?', [first.id]);
      const payload = vault.open(row.snapshot_cifrado, `invoice:${first.id}`).payload;
      let duplicateRejected = false;
      try { await provider.create(payload); } catch (error) {
        assert.equal(error.code, 'PAC_HTTP_409');
        assert.equal(state.httpCalls.at(-1).errorCode, 'idempotency_key_in_use');
        duplicateRejected = true;
      }
      assert(duplicateRejected, 'Facturapi debe rechazar la misma clave de idempotencia');
      const listed = await provider.request(`/invoices?external_id=${encodeURIComponent(first.id)}&limit=100`);
      assert.equal(listed.data.filter(invoice => invoice.external_id === first.id).length, 1);
      state.checks.providerIdempotency = true; save();
    }
    if (mode === 'mercancia') {
      const ppd = await income('mercancia-ppd', false);
      for (const [label, amount] of [['rep-1', '59.16'], ['rep-2', '59.16']]) {
        if (state.checks[label]) continue;
        state.paymentDates ||= {};
        state.paymentDates[label] ||= new Date(Date.now() - 1000).toISOString(); save();
        const payment = await request(`/facturas/${ppd.id}/pagos`, { monto: amount,
          referencia: `SANDBOX-SIN-COBRO-${state.runId}-${label}`, forma: '03', fecha: state.paymentDates[label] });
        const stamped = await emit(label, payment);
        assert.equal(stamped.tipo, 'P'); assert.equal(stamped.total, '0.00');
        assert.equal(stamped.pago.amount, amount);
      }
      const [[payments]] = await pool.execute('SELECT SUM(monto) AS received,COUNT(*) AS installments FROM fiscal_cobro WHERE factura_id=?', [ppd.id]);
      assert.equal(D.fixed(D.decimal(payments.received)), ppd.total);
      assert.equal(Number(payments.installments), 2);
      state.checks.partialPaymentsSettled = true; save();
      if (!state.checks['devolucion-egreso']) {
        await pool.execute("UPDATE pago SET estado='reembolsado',referencia_reembolso=? WHERE pedido_id=?",
          [`SANDBOX-SIN-REEMBOLSO-${state.runId}`, state.orders['mercancia-pue']]);
        const credit = await request(`/facturas/${first.id}/relacionadas`, { operacion: 'devolucion', forma: '03',
          evidencia: 'SANDBOX: devolución sintética total, sin movimiento de dinero' });
        const stamped = await emit('devolucion-egreso', credit);
        assert.equal(stamped.tipo, 'E'); assert.equal(stamped.total, first.total);
      }
      const creditId = state.invoices['devolucion-egreso'].id;
      if (!state.checks.cancellationStatusConfirmed) {
        let canceled = await request(`/facturas/${creditId}/cancelar`, { motivo: '02', evidencia: 'SANDBOX: verificar cancelación del egreso sintético' });
        for (let attempt = 0; canceled.estado !== 'cancelada' && attempt < 4; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 1500));
          canceled = await request(`/facturas/${creditId}/conciliar`, {});
        }
        assert.equal(canceled.estado, 'cancelada', `Cancelación: ${canceled.error_codigo || canceled.cancelacion_estado}`);
        state.checks.cancellationStatusConfirmed = true; save();
      }
      const finalCredit = await request(`/facturas/${creditId}/conciliar`, {});
      assert.equal(finalCredit.estado, 'cancelada');
      state.invoices['devolucion-egreso'].estado = finalCredit.estado;
      const [[creditRow]] = await pool.execute('SELECT pac_id FROM fiscal_factura WHERE id=?', [creditId]);
      const receipt = await provider.download(creditRow.pac_id, 'cancellation_receipt/xml');
      evidence('cancelacion-acuse-respuesta-sandbox.xml', receipt); evidence('cancelacion-detalle.json', finalCredit);
      state.checks.receiptDownloaded = true;
      try {
        inspectCancellationReceipt(receipt, { uuid: finalCredit.uuid, rfc: org.legal.tax_id });
        await service.download({ id: actor.admin, rol: 'admin' }, creditId, 'acuse');
        state.checks.receiptMatchesInvoice = true;
      } catch (error) {
        assert.equal(error.code, 'PAC_RECEIPT_MISMATCH');
        assert(!finalCredit.archivos.some(file => file.formato === 'acuse'), 'No archivar un acuse ajeno');
        assert(finalCredit.historial.some(event => event.codigo === 'PAC_RECEIPT_MISMATCH'));
        state.checks.receiptMatchesInvoice = false;
        state.limitations = ['El acuse devuelto por el sandbox tiene otro RFC/UUID. Se rechazó; la aceptación de un acuse fiscal individual sigue pendiente para producción.'];
      }
      delete state.checks.cancellationWithReceipt;
    }
    if (state.error) { state.resolvedErrors ||= []; state.resolvedErrors.push(state.error); delete state.error; }
    state.completedAt = new Date().toISOString();
    state.status = state.checks.receiptMatchesInvoice === false ? 'passed_with_limitations' : 'passed'; save();
    console.log(JSON.stringify({ status: state.status, mode, database: state.database, evidence: statePath, checks: state.checks }));
  } catch (error) {
    state.status = 'needs_review'; state.error = { code: error.code || error.name, message: error.message };
    save(); console.log(JSON.stringify({ status: state.status, evidence: statePath, error: state.error,
      providerErrors: state.httpCalls.filter(call => call.status >= 400) })); process.exitCode = 1;
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end(); if (root) await root.end(); globalThis.fetch = nativeFetch;
  }
})();
