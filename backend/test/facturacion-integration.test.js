const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const {testEnvironment,seed}=require('./helpers');
testEnvironment();
Object.assign(process.env,{BILLING_KEY_SUPPLIER1:'sk_test_fixture1',BILLING_KEY_SUPPLIER2:'sk_test_fixture2',BILLING_KEY_PLATFORM:'sk_test_fixture3'});
const pool=require('../src/config/db');
const app=require('../src/app');
const jwt=require('jsonwebtoken');
const V=require('../src/services/facturacion/vault');
const {Facturapi,ProviderError}=require('../src/services/facturacion/facturapi');
const {BillingService}=require('../src/services/facturacion/service');
const {fixture,xmlFixture,receiptFixture}=require('./facturacion-fixtures');
const remote=new Map();
let mode='normal',cancelMode='accepted',calls=0,pdfFail=false,receiptFail=false,receiptWrong=false;
const originals={};
for(const name of ['organization','create','get','find','download','cancel','email']) originals[name]=Facturapi.prototype[name];
Facturapi.prototype.organization=async function(){return {id:this.issuer.organizacion,legal:{tax_id:this.issuer.rfc,legal_name:this.issuer.nombre,tax_system:this.issuer.regimen,address:{zip:this.issuer.cp}}};};
Facturapi.prototype.create=async function(payload){
  calls++;
  if(mode==='auth') throw new ProviderError('PAC_HTTP_401',false,503);
  if(mode==='offline') throw new ProviderError('PAC_NETWORK_UNCERTAIN',true);
  const result=fixture(payload,this.issuer);remote.set(result.id,result);
  if(mode==='timeout') throw new ProviderError('PAC_NETWORK_UNCERTAIN',true);
  if(mode==='malformed') return {...result,customer:{tax_id:'WRONG'}};
  return result;
};
Facturapi.prototype.get=async function(id){return remote.get(id);};
Facturapi.prototype.find=async function(id){return [...remote.values()].find(r=>r.external_id===id) || null;};
Facturapi.prototype.download=async function(id,format){
  if(format==='xml')return xmlFixture(remote.get(id));
  if(format==='cancellation_receipt/xml'){
    if(receiptFail)throw new ProviderError('PAC_RECEIPT_FAILED');
    const result=remote.get(id);return receiptFixture(receiptWrong?{...result,uuid:randomUUID()}:result);
  }
  if(pdfFail)throw new ProviderError('PAC_PDF_FAILED');
  return Buffer.from('%PDF-1.4\n% SYNTHETIC TEST FIXTURE - NO FISCAL VALIDITY\n%%EOF');
};
Facturapi.prototype.cancel=async function(id){const r=remote.get(id);r.cancellation_status=cancelMode;
  if(cancelMode==='accepted')r.status='canceled';return r;};
Facturapi.prototype.email=async()=>({ok:true});
let server,url,csrf,issuer1,issuer2,platform;
const profile={rfc:'CCC010101CCC',nombre:'CLIENTE SINTETICO',regimen:'601',cp:'72000',uso:'G01',email:'cliente@example.test'};
async function request(path,body,user=1,method=body?'POST':'GET',headers={}) {
  const response=await fetch(url+path,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,
    ...(user?{Authorization:'Bearer '+jwt.sign({id:user},process.env.JWT_SECRET)}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();return {status:response.status,data};
}
async function checkout({paid=true,products=[{producto_id:1,cantidad:1}],fiscal=false}={}) {
  process.env.BILLING_TAX_PRICING_ENABLED=fiscal?'true':'false';
  const r=await request('/pedidos',{direccion_id:1,items:products,metodo_pago:paid?'transferencia':'contra_entrega',clave_checkout:randomUUID()});
  assert.equal(r.status,201,JSON.stringify(r.data));
  if(paid)assert.equal((await request(`/pagos/${r.data.pago.id}/estado`,{estado:'aprobado',referencia:randomUUID()},3,'PATCH')).status,200);
  else assert.equal((await request(`/pedidos/${r.data.pedido.id}/estado`,{estado:'en_proceso'},3,'PATCH')).status,200);
  return r.data;
}
async function prepare(sale,{issuer=issuer1,metodo='PUE',forma='03',user=1,...rest}={}) {
  return request('/facturacion/facturas',{pedido_id:sale.pedido.id,emisor_id:issuer,metodo,forma,...rest},user);
}
async function issued(options) {
  const sale=await checkout(options),r=await prepare(sale);
  assert.equal(r.status,201,JSON.stringify(r.data));
  const result=await request(`/facturacion/facturas/${r.data.id}/emitir`,{});
  assert.equal(result.data.estado,'prueba',JSON.stringify(result.data));return {sale,invoice:result.data};
}
before(async()=>{
  await seed();await pool.execute('UPDATE inventario SET stock=10000');
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));url=`http://127.0.0.1:${server.address().port}/api`;
  csrf=(await(await fetch(url+'/csrf-token')).json()).csrfToken;
  assert.equal((await request('/facturacion/perfil',profile,1,'PUT')).status,200);
  assert.equal((await request('/facturacion/perfil',{...profile,rfc:'AAA010101AAA',nombre:'PROVEEDOR SINTETICO 1'},4,'PUT')).status,200);
  for(const [supplier,name,rfc,secret,organization] of [[1,'PROVEEDOR SINTETICO 1','AAA010101AAA','BILLING_KEY_SUPPLIER1','supplier1'],
    [2,'PROVEEDOR SINTETICO 2','BBB010101BBB','BILLING_KEY_SUPPLIER2','supplier2'],[null,'PLATAFORMA SINTETICA','DDD010101DDD','BILLING_KEY_PLATFORM','platform']]){
    const r=await request('/facturacion/emisores',{proveedor_id:supplier,clase:supplier?'proveedor':'plataforma',rfc,nombre:name,regimen:'601',cp:'72000',serie:'T',entorno:'test',organizacion:organization,secreto_ref:secret},3);
    assert.equal(r.status,201,JSON.stringify(r.data));
    if(supplier===1)issuer1=r.data.id;else if(supplier===2)issuer2=r.data.id;else platform=r.data.id;
    assert.equal((await request(`/facturacion/emisores/${r.data.id}`,{habilitado:true},3,'PATCH')).status,200);
  }
  for(const id of [1,2,3,4])assert.equal((await request(`/facturacion/productos/${id}`,{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA16'},3,'PUT')).status,200);
});
after(async()=>{
  for(const [name,fn] of Object.entries(originals))Facturapi.prototype[name]=fn;
  if(server)await new Promise(resolve=>server.close(resolve));
  await pool.end();
});
test('migración repetible conserva pedido, pago, usuarios y productos',async()=>{
  const sale=await checkout();const [[prior]]=await pool.execute('SELECT total FROM pedido WHERE id=?',[sale.pedido.id]);
  const conn=await pool.getConnection();
  try{for(const statement of fs.readFileSync(require('node:path').join(__dirname,'../migrations/015_facturacion.sql'),'utf8').split(';').map(s=>s.trim()).filter(Boolean))await conn.query(statement);}
  finally{conn.release();}
  assert.equal((await pool.execute('SELECT total FROM pedido WHERE id=?',[sale.pedido.id]))[0][0].total,prior.total);
});
test('HTTP: autenticación, CSRF, perfil inválido y permisos administrativos',async()=>{
  assert.equal((await request('/facturacion/facturas',null,null)).status,401);
  assert.equal((await request('/facturacion/perfil',profile,1,'PUT',{'X-CSRF-Token':'invalid'})).status,403);
  assert.equal((await request('/facturacion/perfil',{...profile,uso:'D01'},1,'PUT')).status,400);
  assert.equal((await request('/facturacion/perfil',{...profile,rfc:'x'},1,'PUT')).status,400);
  assert.equal((await request('/facturacion/productos/1',{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA16'},4,'PUT')).status,403);
  assert.equal((await request('/facturacion/emisores',{},1)).status,403);
  assert.equal((await request('/facturacion/facturas?estado=invalid')).status,400);
});
test('emisión, cifrado, XML/PDF, doble clic concurrente y separación de emisores',async()=>{
  const sale=await checkout({products:[{producto_id:1,cantidad:2},{producto_id:2,cantidad:3}]});
  const responses=await Promise.all([prepare(sale),prepare(sale)]);
  assert.ok(responses.every(r=>r.status===201),JSON.stringify(responses));assert.equal(responses[0].data.id,responses[1].data.id);
  const id=responses[0].data.id, before=calls;
  const emits=await Promise.all([request(`/facturacion/facturas/${id}/emitir`,{}),request(`/facturacion/facturas/${id}/emitir`,{})]);
  assert.ok(emits.every(r=>r.status===200));assert.equal(calls,before+1);
  const detail=(await request(`/facturacion/facturas/${id}`)).data;
  assert.equal(detail.estado,'prueba');assert.equal(detail.total,'236.64');assert.equal(detail.archivos.length,2);
  assert.equal((await request(`/facturacion/facturas/${id}`,null,2)).status,404);
  assert.equal((await request(`/facturacion/facturas/${id}`,null,5)).status,404);
  assert.equal((await request(`/facturacion/facturas/${id}`,null,4)).status,200);
  const xml=await fetch(url+`/facturacion/facturas/${id}/archivos/xml`,{headers:{Authorization:'Bearer '+jwt.sign({id:1},process.env.JWT_SECRET)}});
  assert.equal(xml.status,200);assert.match(xml.headers.get('Content-Disposition'),/PRUEBA-/);assert.match(await xml.text(),/TimbreFiscalDigital/);
  const [[stored]]=await pool.execute('SELECT snapshot_cifrado FROM fiscal_factura WHERE id=?',[id]);assert.ok(!stored.snapshot_cifrado.includes(profile.rfc));
  assert.equal((await request('/facturacion/facturas',null,5)).data.length,0);
  assert.equal((await prepare(sale,{issuer:issuer2})).status,201);
  assert.equal((await prepare(sale,{forma:'04'})).status,409);
});
test('pedido ajeno, inexistente, cancelado, pago no confirmado y emisor incorrecto',async()=>{
  const sale=await checkout({paid:false});
  assert.equal((await prepare(sale)).status,409);
  assert.equal((await prepare(sale,{user:2})).status,403);
  assert.equal((await prepare(sale,{issuer:issuer2,user:5,metodo:'PPD',forma:'99'})).status,409);
  assert.equal((await prepare({pedido:{id:999999}})).status,404);
  await pool.execute("UPDATE pedido SET estado='cancelado' WHERE id=?",[sale.pedido.id]);
  assert.equal((await prepare(sale,{metodo:'PPD',forma:'99',user:4})).status,409);
});
test('precio fiscal por SKU, mezcla IVA16/0/exento y snapshots inmutables',async()=>{
  for(const [id,tratamiento] of [[2,'IVA0'],[4,'EXENTO']])await request(`/facturacion/productos/${id}`,{clave_producto:'10101501',clave_unidad:'H87',tratamiento},3,'PUT');
  const sale=await checkout({fiscal:true,products:[{producto_id:1,cantidad:1},{producto_id:2,cantidad:10},{producto_id:4,cantidad:1}]});
  assert.equal(Number(sale.pedido.iva),16.32);
  const a=await prepare(sale);assert.equal(a.status,201,JSON.stringify(a.data));assert.equal(a.data.total,'475.32');
  const b=await prepare(sale,{issuer:issuer2});assert.equal(b.status,201);assert.equal(b.data.total,'3.00');
  await request('/facturacion/productos/4',{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA16'},3,'PUT');
  await pool.execute("UPDATE producto SET nombre='Nombre cambiado' WHERE id=4");
  const again=await prepare(sale);assert.equal(again.data.id,a.data.id);
  const result=await request(`/facturacion/facturas/${a.data.id}/emitir`,{});assert.equal(result.data.estado,'prueba');
  await request('/facturacion/productos/2',{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA16'},3,'PUT');
  process.env.BILLING_TAX_PRICING_ENABLED='false';
});
test('clasificación distinta al impuesto histórico bloquea el envío',async()=>{
  const sale=await checkout();
  await request('/facturacion/productos/1',{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA0'},3,'PUT');
  const before=calls;const result=await prepare(sale);
  assert.equal(result.status,409);assert.equal(result.data.code,'ORDER_TAX_MISMATCH');assert.equal(calls,before);
  await request('/facturacion/productos/1',{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA16'},3,'PUT');
  await pool.execute('UPDATE pago SET monto=monto-1 WHERE pedido_id=?',[sale.pedido.id]);
  const mismatch=await prepare(sale);assert.equal(mismatch.status,409);assert.equal(mismatch.data.code,'ORDER_PAYMENT_MISMATCH');assert.equal(calls,before);
});
test('timeout tras emisión remota se recupera sin repetir POST',async()=>{
  const sale=await checkout(),prepared=await prepare(sale),before=calls;
  mode='timeout';const first=await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{});mode='normal';
  assert.equal(first.data.estado,'verificacion');
  const recovered=await request(`/facturacion/facturas/${prepared.data.id}/conciliar`,{});
  assert.equal(recovered.data.estado,'prueba');assert.equal(calls,before+1);
});
test('pérdida de conexión y búsqueda vacía no autorizan un nuevo timbrado',async()=>{
  const sale=await checkout(),prepared=await prepare(sale),before=calls;
  mode='offline';await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{});mode='normal';
  for(let i=0;i<2;i++)assert.equal((await request(`/facturacion/facturas/${prepared.data.id}/conciliar`,{})).data.estado,'verificacion');
  assert.equal(calls,before+1);
});
test('autenticación PAC fallida permite reintento explícito sin marcar timbrado',async()=>{
  const sale=await checkout(),prepared=await prepare(sale);
  mode='auth';const first=await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{});mode='normal';
  assert.equal(first.data.estado,'error');assert.equal(first.data.uuid,null);
  assert.equal((await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{})).data.estado,'prueba');
});
test('respuesta inconsistente no se confirma, falla PDF no reemite XML',async()=>{
  let sale=await checkout(),prepared=await prepare(sale);
  mode='malformed';assert.equal((await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{})).data.estado,'verificacion');mode='normal';
  pdfFail=true;const {invoice}=await issued();pdfFail=false;
  assert.deepEqual(invoice.archivos.map(f=>f.formato),['xml']);
  const before=calls,recovered=await request(`/facturacion/facturas/${invoice.id}/conciliar`,{});
  assert.equal(recovered.data.archivos.length,2);assert.equal(calls,before);
});
test('PPD: parcialidades, saldo, proporción, duplicados concurrentes y exceso',async()=>{
  const sale=await checkout({paid:false}),prepared=await prepare(sale,{metodo:'PPD',forma:'99',user:4});
  assert.equal(prepared.status,201,JSON.stringify(prepared.data));
  const invoice=(await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{},4)).data;
  assert.equal(invoice.estado,'prueba');
  const body={monto:'60.00',forma:'03',fecha:new Date().toISOString(),referencia:'COBRO-PARCIAL-1'};
  const results=await Promise.all([request(`/facturacion/facturas/${invoice.id}/pagos`,body,4),request(`/facturacion/facturas/${invoice.id}/pagos`,body,4)]);
  assert.ok(results.every(r=>r.status===200),JSON.stringify(results));assert.equal(results[0].data.id,results[1].data.id);
  assert.equal((await request(`/facturacion/facturas/${invoice.id}/pagos`,{...body,referencia:'COBRO-PARCIAL-2'},4)).status,409);
  const rep=(await request(`/facturacion/facturas/${results[0].data.id}/emitir`,{},4)).data;
  assert.equal(rep.estado,'prueba',JSON.stringify(rep));assert.equal(rep.total,'0.00');
  const remaining=await request(`/facturacion/facturas/${invoice.id}/pagos`,{...body,monto:'58.32',referencia:'COBRO-PARCIAL-2'},4);
  assert.equal(remaining.status,200,JSON.stringify(remaining.data));
  const [[stored]]=await pool.execute('SELECT snapshot_cifrado FROM fiscal_factura WHERE id=?',[remaining.data.id]);
  const doc=V.open(stored.snapshot_cifrado,`invoice:${remaining.data.id}`).payload.complements[0].data[0].related_documents[0];
  assert.equal(doc.installment,2);assert.equal(doc.last_balance,58.32);
  assert.equal((await request(`/facturacion/facturas/${remaining.data.id}/emitir`,{},4)).data.estado,'prueba');
  assert.equal((await request(`/facturacion/facturas/${invoice.id}/pagos`,{...body,monto:'0.01',referencia:'EXCESO'},4)).status,409);
});
test('cancelación pendiente, rechazada y aceptada conservan estado autorizado',async()=>{
  const {invoice}=await issued();const data={motivo:'03',evidencia:'Solicitud de cancelación de prueba'};
  assert.equal((await request(`/facturacion/facturas/${invoice.id}/cancelar`,data,1)).status,404);
  cancelMode='pending';assert.equal((await request(`/facturacion/facturas/${invoice.id}/cancelar`,data,4)).data.estado,'cancelacion_pendiente');
  const r=[...remote.values()].find(r=>r.external_id===invoice.id);r.cancellation_status='rejected';
  assert.equal((await request(`/facturacion/facturas/${invoice.id}/conciliar`,{},4)).data.estado,'prueba');
  cancelMode='accepted';const accepted=await request(`/facturacion/facturas/${invoice.id}/cancelar`,data,4);
  assert.equal(accepted.data.estado,'cancelada');assert.ok(accepted.data.archivos.some(f=>f.formato==='acuse'));
});
test('sustitución exige nuevo CFDI del mismo emisor, relacionado con el original',async()=>{
  const {invoice}=await issued();
  assert.equal((await request(`/facturacion/facturas/${invoice.id}/cancelar`,{motivo:'01',evidencia:'Corrección'},4)).status,400);
  const related=await request(`/facturacion/facturas/${invoice.id}/relacionadas`,{operacion:'sustitucion',evidencia:'Corrección de datos'},4);
  assert.equal(related.status,200,JSON.stringify(related.data));
  assert.equal((await request(`/facturacion/facturas/${related.data.id}/emitir`,{},4)).data.estado,'prueba');
  const canceled=await request(`/facturacion/facturas/${invoice.id}/cancelar`,{motivo:'01',sustituto_id:related.data.id,evidencia:'Sustitución documentada'},4);
  assert.equal(canceled.data.estado,'cancelada');
});
test('reembolso real del flujo comercial permite nota de crédito total con relación 01',async()=>{
  const {invoice,sale}=await issued();
  const body={operacion:'devolucion',forma:'03',evidencia:'Referencia de devolución de prueba'};
  assert.equal((await request(`/facturacion/facturas/${invoice.id}/relacionadas`,body,4)).status,409);
  assert.equal((await request(`/pagos/${sale.pago.id}/estado`,{estado:'reembolsado',referencia_reembolso:'REFUND-FISCAL-TEST'},3,'PATCH')).status,200);
  const credit=await request(`/facturacion/facturas/${invoice.id}/relacionadas`,body,4);
  assert.equal(credit.status,200,JSON.stringify(credit.data));assert.equal(credit.data.tipo,'E');assert.equal(credit.data.total,invoice.total);
  assert.equal((await request(`/facturacion/facturas/${credit.data.id}/emitir`,{},4)).data.estado,'prueba');
});
test('comisión se factura al proveedor por plataforma y conserva trazabilidad',async()=>{
  const sale=await checkout();const r=await prepare(sale,{issuer:platform,user:3,proveedor_id:1,evidencia:'Liquidación de prueba: comisión retenida',
    concepto:{clave_producto:'80141600',clave_unidad:'E48',tratamiento:'IVA16'}});
  assert.equal(r.status,201,JSON.stringify(r.data));assert.equal(r.data.receptor.rfc,'AAA010101AAA');assert.equal(r.data.total,'2.32');
  assert.equal((await request(`/facturacion/facturas/${r.data.id}`,null,1)).status,404);
  assert.equal((await request(`/facturacion/facturas/${r.data.id}`,null,4)).status,200);
  assert.equal((await request(`/facturacion/facturas/${r.data.id}/emitir`,{},3)).data.estado,'prueba');
});
test('recuperación de worker tras caída usa GET sin emitir de nuevo',async()=>{
  const sale=await checkout(),prepared=await prepare(sale);mode='timeout';
  await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{});mode='normal';
  await pool.execute('UPDATE fiscal_factura SET siguiente_consulta=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE),bloqueo_hasta=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE) WHERE id=?',[prepared.data.id]);
  const before=calls;await new BillingService().work();
  assert.equal((await request(`/facturacion/facturas/${prepared.data.id}`)).data.estado,'prueba');assert.equal(calls,before);
});

test('recupera acuse de cancelación sin reabrir ni reemitir el comprobante',async()=>{
  const {invoice}=await issued();receiptFail=true;
  const result=await request(`/facturacion/facturas/${invoice.id}/cancelar`,{motivo:'03',evidencia:'Prueba de recuperación'},4);
  receiptFail=false;assert.equal(result.data.estado,'cancelada');assert.ok(!result.data.archivos.some(f=>f.formato==='acuse'));
  const before=calls,recovered=await request(`/facturacion/facturas/${invoice.id}/conciliar`,{},4);
  assert.equal(recovered.data.estado,'cancelada');assert.ok(recovered.data.archivos.some(f=>f.formato==='acuse'));assert.equal(calls,before);
});

test('acuse ajeno queda pendiente; recuperar el correcto conserva cancelación y no reemite',async()=>{
  const {invoice}=await issued();let result;
  receiptWrong=true;
  try {result=await request(`/facturacion/facturas/${invoice.id}/cancelar`,{motivo:'03',evidencia:'Prueba de acuse ajeno'},4);}
  finally {receiptWrong=false;}
  assert.equal(result.data.estado,'cancelada');
  assert.ok(!result.data.archivos.some(f=>f.formato==='acuse'));
  assert.ok(result.data.historial.some(e=>e.accion==='acuse_pendiente'&&e.codigo==='PAC_RECEIPT_MISMATCH'));
  const before=calls,recovered=await request(`/facturacion/facturas/${invoice.id}/conciliar`,{},4);
  assert.equal(recovered.data.estado,'cancelada');assert.ok(recovered.data.archivos.some(f=>f.formato==='acuse'));
  assert.equal(calls,before);
  const [[original]]=await pool.execute("SELECT * FROM fiscal_archivo WHERE factura_id=? AND formato='acuse'",[invoice.id]);
  const other=receiptFixture({uuid:randomUUID(),_issuer:{rfc:'AAA010101AAA'}});
  try {
    await pool.execute("UPDATE fiscal_archivo SET contenido_cifrado=?,sha256=? WHERE factura_id=? AND formato='acuse'",
      [V.seal(other.toString('base64'),`file:${invoice.id}:acuse`),V.hash(other),invoice.id]);
    const denied=await request(`/facturacion/facturas/${invoice.id}/archivos/acuse`,null,4);
    assert.equal(denied.status,502);assert.equal(denied.data.code,'PAC_RECEIPT_MISMATCH');
  } finally {
    await pool.execute("UPDATE fiscal_archivo SET contenido_cifrado=?,sha256=? WHERE factura_id=? AND formato='acuse'",
      [original.contenido_cifrado,original.sha256,invoice.id]);
  }
});

test('CFDI PPD impide cancelar el pedido sin resolver antes la factura',async()=>{
  const sale=await checkout({paid:false}),prepared=await prepare(sale,{metodo:'PPD',forma:'99',user:4});
  assert.equal((await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{},4)).data.estado,'prueba');
  assert.equal((await request(`/pedidos/${sale.pedido.id}/estado`,{estado:'cancelado'},3,'PATCH')).status,409);
  assert.equal((await request(`/facturacion/facturas/${prepared.data.id}/cancelar`,{motivo:'03',evidencia:'Venta no realizada'},4)).data.estado,'cancelada');
  assert.equal((await request(`/pedidos/${sale.pedido.id}/estado`,{estado:'cancelado'},3,'PATCH')).status,200);
});

test('modificación comercial después de preparar bloquea POST y deja evidencia',async()=>{
  const sale=await checkout(),prepared=await prepare(sale),before=calls;
  await pool.execute('UPDATE pedido_item SET precio_unitario=precio_unitario+1 WHERE pedido_id=?',[sale.pedido.id]);
  const r=await request(`/facturacion/facturas/${prepared.data.id}/emitir`,{});
  assert.equal(r.data.estado,'error');assert.equal(r.data.error_codigo,'ORDER_CHANGED');assert.equal(calls,before);
});

test('registro de envío sobrevive a fallo local al archivar respuesta del proveedor',async()=>{
  const sale=await checkout(),prepared=await prepare(sale),service=new BillingService(),archive=service.archive,before=calls;
  service.archive=async()=>{throw new Error('Simulated local storage outage');};
  await service.enqueue({id:1,rol:'cliente'},prepared.data.id);
  assert.equal((await service.detail({id:1,rol:'cliente'},prepared.data.id)).estado,'verificacion');
  service.archive=archive;
  assert.equal((await service.reconcile({id:1,rol:'cliente'},prepared.data.id)).estado,'prueba');assert.equal(calls,before+1);
});
