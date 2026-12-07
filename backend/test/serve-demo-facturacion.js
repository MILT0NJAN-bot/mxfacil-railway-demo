// Demostracion local: base aislada, identidades ficticias y proveedor fiscal simulado.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {testEnvironment,seed}=require('./helpers');
const scenario=require('./facturacion-demo-case.json');
testEnvironment('mxfacil_audit_ui');
Object.assign(process.env,{ALLOWED_ORIGINS:`http://127.0.0.1:${scenario.uiPort}`,
  FRONTEND_URL:`http://127.0.0.1:${scenario.uiPort}`,BACKEND_URL:`http://127.0.0.1:${scenario.apiPort}`,
  BILLING_PRODUCTION_AUTHORIZED:'false',BILLING_FISCAL_REVIEW_APPROVED:'false',
  BILLING_WORKER_ENABLED:'false',BILLING_TAX_PRICING_ENABLED:'true',
  BILLING_KEY_DEMO_RAUL:'sk_test_demo_local_raul',BILLING_KEY_DEMO_GABRIEL:'sk_test_demo_local_gabriel',
  BILLING_KEY_DEMO_PLATAFORMA:'sk_test_demo_local_plataforma'});
const {Facturapi,ProviderError}=require('../src/services/facturacion/facturapi');
const {fixture,xmlFixture,receiptFixture}=require('./facturacion-fixtures');
const D=require('../src/services/facturacion/domain');
const remote=new Map();
const dataDir=path.resolve(__dirname,'../../.audit/facturacion/demo',process.env.DB_NAME);
fs.mkdirSync(dataDir,{recursive:true});
const persist=()=>fs.writeFileSync(path.join(dataDir,'comprobantes-simulados.json'),JSON.stringify([...remote.values()],null,2)+'\n');
function owned(issuer,id){const r=remote.get(id);if(!r||r._issuer.organizacion!==issuer.organizacion)throw new ProviderError('PAC_HTTP_404',false,404);return r;}
Facturapi.prototype.organization=async function(){return{id:this.issuer.organizacion,legal:{tax_id:this.issuer.rfc,
  legal_name:this.issuer.nombre,tax_system:this.issuer.regimen,address:{zip:this.issuer.cp}}};};
Facturapi.prototype.create=async function(payload){
  if([...remote.values()].some(r=>r._issuer.organizacion===this.issuer.organizacion&&r._payload.idempotency_key===payload.idempotency_key))throw new ProviderError('PAC_HTTP_409',true);
  const r=fixture(payload,this.issuer);r._demoStamp=new Date().toISOString().slice(0,19);remote.set(r.id,r);persist();return r;
};
Facturapi.prototype.get=async function(id){return owned(this.issuer,id);};
Facturapi.prototype.find=async function(id){return[...remote.values()].find(r=>r._issuer.organizacion===this.issuer.organizacion&&r.external_id===id)||null;};
Facturapi.prototype.download=async function(id,format){
  const r=owned(this.issuer,id);
  if(format==='xml')return Buffer.from(xmlFixture(r).toString().replace('2026-11-16T00:00:00',r._demoStamp));
  if(format==='cancellation_receipt/xml')return Buffer.from(receiptFixture(r).toString().replace('2026-11-17T12:00:00',r._demoCanceledAt||r._demoStamp));
  if(format!=='pdf')throw new ProviderError('PAC_HTTP_400',false,400);
  const calc=r.type==='P'?null:D.calculate(r._payload.items);
  const document={type:r.type,uuid:r.uuid,issuer:r._issuer,customer:r.customer,series:r._payload.series,
    folio:r._payload.folio_number,date:r._demoStamp,total:r.total,subtotal:calc?.subtotal||'0.00',
    items:calc?.items||[],method:r._payload.payment_method,form:r._payload.payment_form,
    payment:r.type==='P'?r._payload.complements[0].data[0].related_documents[0]:null};
  return execFileSync(process.env.MXFACIL_DEMO_PYTHON,[path.join(__dirname,'facturacion-demo-pdf.py')],
    {input:JSON.stringify(document),stdio:['pipe','pipe','pipe'],timeout:20000,maxBuffer:5*1024*1024});
};
Facturapi.prototype.cancel=async function(id){const r=owned(this.issuer,id);r.status='canceled';r.cancellation_status='accepted';r._demoCanceledAt=new Date().toISOString().slice(0,19);persist();return r;};
Facturapi.prototype.email=async function(id){owned(this.issuer,id);return{simulated:true};};

const express=require('express');
const jwt=require('jsonwebtoken');
const pool=require('../src/config/db');
const {BillingService}=require('../src/services/facturacion/service');
const app=require('../src/app');
const host=express();
host.use('/fonts',express.static(path.resolve(__dirname,'../../frontend/public/fonts')));
let ready=false,server;
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function caseHtml(){
  const ui=`http://127.0.0.1:${scenario.uiPort}`;
  return`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Caso de prueba - Comercio Facil</title>
  <link rel="stylesheet" href="/fonts/typography.css">
  <style>body{font-size:16px;line-height:1.5;margin:0;background:#f3f7fa;color:#16324f}main{max-width:980px;margin:auto;padding:30px 22px}h1{font-size:32px;line-height:1.2}h2{margin-top:30px}a{color:#096b85}table{width:100%;border-collapse:collapse;background:white}td,th{text-align:left;padding:10px;border-bottom:1px solid #dae5eb}section{background:white;padding:18px 22px;margin:18px 0;border-radius:12px}.notice{background:#fff4d4;padding:14px;border-radius:8px}code{background:#eef3f7;padding:3px 6px}li{margin:9px 0}.scroll{overflow:auto}.links a{display:inline-block;padding:9px;background:#e6f4f6;margin:5px;border-radius:6px}</style>
  <main><p class="notice"><strong>DEMO LOCAL</strong> - Datos ficticios y comprobantes simulados. Sin conexion a Facturapi/SAT ni movimientos reales de dinero.</p>
  <h1>Caso de prueba de facturacion</h1><p>Fecha objetivo: ${scenario.date}. Cada arranque prepara una nueva base aislada.</p>
  <p><a href="/demo/guia.pdf">Descargar guia imprimible PDF</a> | <a href="${ui}/auth">Abrir aplicacion</a></p>
  <section><h2>Cuentas</h2><p>Contrasena comun: <code>${scenario.password}</code>. Cierra sesion antes de cambiar de rol.</p><div class="scroll"><table><tr><th>Rol</th><th>Nombre</th><th>Correo</th></tr>${scenario.users.map(u=>`<tr><td>${u.role}</td><td>${escape(u.name)}</td><td>${u.email}</td></tr>`).join('')}</table></div></section>
  <section><h2>Datos fiscales ficticios</h2><div class="scroll"><table><tr><th>Parte</th><th>RFC ficticio</th><th>Regimen</th><th>CP</th></tr>${[scenario.company,scenario.buyer,...scenario.suppliers].map(p=>`<tr><td>${escape(p.nombre)}</td><td>${p.rfc}</td><td>${p.regimen}</td><td>${p.cp}</td></tr>`).join('')}</table></div></section>
  <section><h2>Pedido 1: compra multivendedor</h2><p>Dos rastrillos de Raul y una bolsa de frijoles de Gabriel. Subtotal $408.00 + IVA $32.64 = <strong>$440.64</strong>.</p><p>Factura de Raul: <strong>$236.64</strong>. Factura de Gabriel: <strong>$204.00</strong>. Comision a cada proveedor: <strong>$4.64</strong>.</p><p>Para comisiones: emisor Comercio Facil, PUE, forma 03, proveedor 1 o 2, evidencia DEMO-LIQ-001 o DEMO-LIQ-002, clave 80141601, unidad E48, IVA16.</p><div class="links"><a href="${ui}/mis-facturas?pedido_id=1">Comprador: facturas de compra</a><a href="${ui}/admin/facturacion?pedido_id=1">Administrador: comisiones</a></div></section>
  <section><h2>Pedido 2: PPD y dos pagos</h2><p>Total <strong>$118.32</strong>. Como Raul: PPD, forma 99. Despues registrar dos pagos de <strong>$59.16</strong>, forma 03 y referencias DEMO-PARCIAL-1 / DEMO-PARCIAL-2.</p><p>El saldo pasa de $118.32 a $59.16 y luego a $0.00. El total de cada CFDI P es cero. Fecha con zona lista para copiar: <code>${new Date(Date.now()-60000).toISOString()}</code>. Actualiza esta pagina para obtener otra fecha actual.</p><div class="links"><a href="${ui}/vendedor/facturacion?pedido_id=2">Proveedor Raul: credito</a></div></section>
  <section><h2>Pedido 3: devolucion total</h2><ol><li>Como Raul, emitir primero la factura PUE por $118.32.</li><li>Cambiar a admin@example.test. En Pedidos, abrir #3 y pulsar Registrar reembolso total, referencia DEMO-REEMB-003.</li><li>Volver a Raul y, en la factura, Operaciones del emisor: devolucion total, forma 03, evidencia DEMO-DEV-003.</li><li>El egreso es $118.32, relacionado con el ingreso. Opcional: cancelar el egreso, motivo 02 y evidencia DEMO-CANCEL-003.</li></ol><div class="links"><a href="${ui}/vendedor/facturacion?pedido_id=3">Proveedor: factura y egreso</a><a href="${ui}/admin/pedidos">Administrador: reembolso</a></div></section>
  <section><h2>Controles</h2><ul><li>El estado final de una emision es Prueba, nunca Timbrada.</li><li>Los XML/PDF deben abrir y corresponder al emisor, receptor e importe del caso.</li><li>Repetir una emision confirmada conserva el UUID simulado.</li><li>La cuenta otra@example.test no ve estos comprobantes. Un proveedor no gestiona los de otro.</li></ul><p class="notice">Pendientes de desarrollo: ${scenario.pending.join(', ')}. No se calculan retenciones ni se realiza liquidacion bancaria. Los impuestos son ilustrativos.</p></section>
  <p>Para repetir desde cero: cierra la consola de esta demo y ejecuta de nuevo el lanzador. Las bases anteriores se conservan como evidencia.</p></main></html>`;
}
host.get('/demo-ready',(req,res)=>res.status(ready?200:503).json({demo:true,case:scenario.id,ready,database:process.env.DB_NAME,artifacts:dataDir}));
host.get('/demo',(req,res)=>res.type('html').send(caseHtml()));
host.get('/demo/guia.pdf',(req,res)=>res.sendFile(path.resolve(__dirname,'../../output/pdf/caso-prueba-facturacion-2026-11-19.pdf')));
host.use(express.json({limit:'10kb'}));
host.use((req,res,next)=>{
  res.setHeader('X-Demo-Local','true');
  if(/\/(stripe|paypal|mercadopago|google)(\/|$)/i.test(req.path))return res.status(403).json({message:'La demostracion usa pagos y usuarios ficticios; los servicios externos estan deshabilitados.'});
  if(req.method==='POST'&&req.path==='/api/pedidos'&&!['transferencia','contra_entrega'].includes(req.body.metodo_pago))return res.status(422).json({message:'En esta demo elige transferencia simulada o contra entrega.'});
  next();
});
host.use(app);

async function main(){
  assert(process.env.MXFACIL_DEMO_PYTHON,'Falta configurar el runtime PDF de la demostracion');
  await seed();
  const service=new BillingService(),admin={id:3,rol:'admin'};
  for(const user of scenario.users)await pool.execute('UPDATE usuario SET nombre=? WHERE id=?',[user.name,user.id]);
  await pool.query('UPDATE producto SET activo=0');
  for(const product of scenario.products){
    const [category]=await pool.execute("INSERT INTO categoria(nombre,tipo) VALUES(?,'no_perecedero')",[product.category]);
    await pool.execute('UPDATE producto SET nombre=?,precio=?,presentacion=?,categoria_id=?,activo=1 WHERE id=?',[product.name,product.base,product.pack,category.insertId,product.id]);
    await pool.execute('UPDATE inventario SET stock=100 WHERE producto_id=?',[product.id]);
    await service.configureProduct(admin,product.id,{clave_producto:product.productKey,clave_unidad:product.unitKey,tratamiento:product.tax});
  }
  await service.saveProfile({id:1},scenario.buyer);
  await service.saveProfile({id:3},scenario.company);
  for(const supplier of scenario.suppliers){
    await pool.execute('UPDATE proveedor SET nombre=?,rfc=?,contacto_email=? WHERE id=?',[supplier.nombre,supplier.rfc,supplier.email,supplier.id]);
    await service.saveProfile({id:supplier.userId},supplier);
    const issuer=await service.createIssuer(admin,{...supplier,clase:'proveedor',proveedor_id:supplier.id,serie:supplier.series,
      entorno:'test',organizacion:`demo-proveedor-${supplier.id}`,secreto_ref:supplier.id===1?'BILLING_KEY_DEMO_RAUL':'BILLING_KEY_DEMO_GABRIEL'});
    assert.equal(issuer.id,supplier.id);await service.enableIssuer(admin,issuer.id,true);
  }
  const platform=await service.createIssuer(admin,{...scenario.company,clase:'plataforma',serie:'DEMO-CF',entorno:'test',organizacion:'demo-plataforma',secreto_ref:'BILLING_KEY_DEMO_PLATAFORMA'});
  assert.equal(platform.id,3);await service.enableIssuer(admin,platform.id,true);
  server=host.listen(scenario.apiPort,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const api=`http://127.0.0.1:${scenario.apiPort}/api`;
  const csrf=(await(await fetch(api+'/csrf-token')).json()).csrfToken;
  async function request(route,body,user=1,method='POST'){
    const response=await fetch(api+route,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,Authorization:'Bearer '+jwt.sign({id:user},process.env.JWT_SECRET)},body:JSON.stringify(body)});
    const data=await response.json();assert(response.ok,`${route}: ${data.message||response.status}`);return data;
  }
  for(const order of scenario.orders){
    const created=await request('/pedidos',{direccion_id:1,items:order.items,metodo_pago:order.paid?'transferencia':'contra_entrega',clave_checkout:randomUUID()});
    assert.equal(created.pedido.id,order.id);assert.equal(D.fixed(D.decimal(created.pedido.total)),order.total);
    if(order.paid){
      await request(`/pagos/${created.pago.id}/estado`,{estado:'aprobado',referencia:`DEMO-COBRO-${order.id}`},3,'PATCH');
      await pool.execute("UPDATE pedido SET estado='entregado',recibido_cliente_en=UTC_TIMESTAMP(3) WHERE id=?",[order.id]);
      await pool.execute("UPDATE envio SET estado='entregado',fecha_envio=UTC_TIMESTAMP(),fecha_entrega=UTC_TIMESTAMP() WHERE pedido_id=?",[order.id]);
    }else await request(`/pedidos/${order.id}/estado`,{estado:'en_proceso'},3,'PATCH');
  }
  fs.writeFileSync(path.join(dataDir,'caso.json'),JSON.stringify({...scenario,database:process.env.DB_NAME,createdAt:new Date().toISOString()},null,2)+'\n');
  fs.writeFileSync(path.join(dataDir,'claves-simulacion.json'),JSON.stringify(Object.fromEntries(['JWT_SECRET','HMAC_SECRET','CSRF_SECRET','ENCRYPTION_KEY','BILLING_ENCRYPTION_KEY'].map(name=>[name,process.env[name]])),null,2)+'\n');
  ready=true;console.log(`Demostracion preparada: http://127.0.0.1:${scenario.uiPort}/mis-facturas?pedido_id=1`);
  console.log(`Guia y cuentas: http://127.0.0.1:${scenario.apiPort}/demo`);
}
async function stop(){if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}await pool.end();process.exit(0);}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
main().catch(async error=>{console.error('No se pudo preparar la demostracion:',error.code||error.message);if(server)server.closeAllConnections();await pool.end();process.exit(1);});
