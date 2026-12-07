// Browser-test server only. Never imports .env or sends requests to a real PAC.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {testEnvironment,seed}=require('./helpers');
testEnvironment('mxfacil_audit_ui');
Object.assign(process.env,{ALLOWED_ORIGINS:'http://127.0.0.1:5178',FRONTEND_URL:'http://127.0.0.1:5178',
  BACKEND_URL:'http://127.0.0.1:3008',BILLING_KEY_E2E:'sk_test_synthetic_browser_fixture',BILLING_TAX_PRICING_ENABLED:'true'});
const {Facturapi}=require('../src/services/facturacion/facturapi');
const {fixture,xmlFixture,receiptFixture}=require('./facturacion-fixtures');
const remote=new Map();
Facturapi.prototype.organization=async function(){return {id:this.issuer.organizacion,legal:{tax_id:this.issuer.rfc,legal_name:this.issuer.nombre,tax_system:this.issuer.regimen,address:{zip:this.issuer.cp}}};};
Facturapi.prototype.create=async function(payload){const r=fixture(payload,this.issuer);remote.set(r.id,r);return r;};
Facturapi.prototype.get=async id=>remote.get(id);
Facturapi.prototype.find=async id=>[...remote.values()].find(r=>r.external_id===id) || null;
Facturapi.prototype.download=async(id,format)=>format==='xml'?xmlFixture(remote.get(id)):
  format==='pdf'?Buffer.from('%PDF-1.4\n% SYNTHETIC BROWSER TEST ONLY\n%%EOF'):receiptFixture(remote.get(id));
Facturapi.prototype.cancel=async id=>Object.assign(remote.get(id),{status:'canceled',cancellation_status:'accepted'});
Facturapi.prototype.email=async()=>({ok:true});
const {BillingService}=require('../src/services/facturacion/service');
const pool=require('../src/config/db');
const app=require('../src/app');
const jwt=require('jsonwebtoken');
let server;
async function main(){
  await seed();
  const service=new BillingService(),admin={id:3,rol:'admin'};
  await service.saveProfile({id:1},{rfc:'CCC010101CCC',nombre:'CLIENTE SINTETICO',regimen:'601',cp:'72000',uso:'G01',email:'cliente@example.test'});
  const issuer=await service.createIssuer(admin,{clase:'proveedor',proveedor_id:1,rfc:'AAA010101AAA',nombre:'PROVEEDOR SINTETICO',regimen:'601',cp:'72000',serie:'UI',entorno:'test',organizacion:'browser-fixture',secreto_ref:'BILLING_KEY_E2E'});
  await service.enableIssuer(admin,issuer.id,true);
  await service.configureProduct(admin,1,{clave_producto:'10101501',clave_unidad:'H87',tratamiento:'IVA16'});
  server=app.listen(3008,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:3008/api',csrf=(await(await fetch(base+'/csrf-token')).json()).csrfToken;
  async function request(path,body,user=1,method='POST'){
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,
      Authorization:'Bearer '+jwt.sign({id:user},process.env.JWT_SECRET)},body:JSON.stringify(body)});
    const data=await response.json();assert.ok(response.ok,JSON.stringify(data));return data;
  }
  for(const paid of [true,false]){
    const order=await request('/pedidos',{direccion_id:1,items:[{producto_id:1,cantidad:1}],metodo_pago:paid?'transferencia':'contra_entrega',clave_checkout:randomUUID()});
    if(paid)await request(`/pagos/${order.pago.id}/estado`,{estado:'aprobado',referencia:'SYNTHETIC-E2E'},3,'PATCH');
    else await request(`/pedidos/${order.pedido.id}/estado`,{estado:'en_proceso'},3,'PATCH');
  }
  app.get('/fiscal-e2e-ready',(req,res)=>res.json({test:true}));
  console.log('Fiscal browser tests ready on local port 3008 (synthetic PAC, isolated database).');
}
async function stop(){if(server)await new Promise(resolve=>server.close(resolve));await pool.end();process.exit(0);}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
main().catch(error=>{console.error('Fiscal test server failed:',error.message);process.exit(1);});
