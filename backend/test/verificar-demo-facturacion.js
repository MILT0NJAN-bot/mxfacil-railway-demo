// Ensayo explicito de la demostracion local. Nunca se ejecuta contra la app normal.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const scenario=require('./facturacion-demo-case.json');
const api=`http://127.0.0.1:${scenario.apiPort}/api`;
const ui=`http://127.0.0.1:${scenario.uiPort}`;
let csrf,artifacts;
const tokens=new Map(),checks=[],documents=[];
async function call(route,body,user=3,method=body?'POST':'GET',status=200){
  const response=await fetch(api+route,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,
    ...(tokens.has(user)?{Authorization:'Bearer '+tokens.get(user)}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
  const data=await response.json();assert.equal(response.status,status,`${route}: ${data.message||response.status}`);return data;
}
async function emit(prepared){
  const row=await call(`/facturacion/facturas/${prepared.id}/emitir`,{});
  assert.equal(row.estado,'prueba',row.error_codigo);assert.equal(row.validacion_sat,false);
  for(const format of ['xml','pdf']){
    assert(row.archivos.some(file=>file.formato===format),`Falta ${format}`);
    const response=await fetch(`${api}/facturacion/facturas/${row.id}/archivos/${format}`,{headers:{Authorization:'Bearer '+tokens.get(3)}});
    assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer());
    assert.match(response.headers.get('content-disposition'),/PRUEBA-/);
    if(format==='pdf')assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
    fs.writeFileSync(path.join(artifacts,`${row.serie}-${row.folio}.${format}`),bytes);
  }
  documents.push({id:row.id,uuid:row.uuid,series:row.serie,folio:row.folio,type:row.tipo,total:row.total});return row;
}
async function income(order,issuer,method='PUE',extra={}){
  const prepared=await call('/facturacion/facturas',{pedido_id:order,emisor_id:issuer,metodo:method,forma:method==='PUE'?'03':'99',...extra},3,'POST',201);
  return emit(prepared);
}
async function browserCheck(){
  const {chromium}=require('../../frontend/node_modules/@playwright/test');
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    page.on('dialog',dialog=>dialog.accept());
    async function login(target,email){
      await page.goto(ui+target);await page.getByLabel('Correo electrónico',{exact:true}).fill(email);
      await page.getByLabel('Contraseña',{exact:true}).fill(scenario.password);
      await page.getByRole('button',{name:'Iniciar sesión',exact:true}).last().click();
    }
    await login('/mis-facturas?pedido_id=1','cliente@example.test');
    await page.getByRole('heading',{name:'Facturación',exact:true}).waitFor();
    await page.getByText('Demostración local · datos ficticios',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Consultar proveedores de mi compra'}).click();
    await page.getByRole('combobox',{name:'Emisor de la factura',exact:true}).selectOption('1');
    await page.getByRole('combobox',{name:'Forma de pago comprobada',exact:true}).selectOption('03');
    await page.getByRole('button',{name:'Preparar factura',exact:true}).click();
    const detail=page.getByRole('region',{name:'Detalle de factura'});
    await detail.waitFor();
    const submit=detail.getByRole('button',{name:'Solicitar emisión de prueba',exact:true});
    if(await submit.count())await submit.click();
    await detail.getByText('Prueba · sin validez fiscal',{exact:true}).waitFor();
    const pending=page.waitForEvent('download');await detail.getByRole('button',{name:'Descargar PDF',exact:true}).click();
    const download=await pending;assert.equal(await download.failure(),null);await download.saveAs(path.join(artifacts,'navegador-raul.pdf'));
    await page.screenshot({path:path.join(artifacts,'pantalla-comprador.png'),fullPage:true});
    await page.context().clearCookies();await page.evaluate(()=>localStorage.clear());
    await login('/vendedor/pedidos','vendedor@example.test');
    await page.getByRole('button',{name:'Ver pedido #3',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Registrar reembolso total',exact:true}).count(),0);
    await page.context().clearCookies();await page.evaluate(()=>localStorage.clear());
    await login('/admin/pedidos','admin@example.test');
    await page.getByRole('button',{name:'Ver pedido #3',exact:true}).click();
    await page.getByRole('button',{name:'Registrar reembolso total',exact:true}).waitFor();
    await page.screenshot({path:path.join(artifacts,'pantalla-reembolso.png'),fullPage:true});
    checks.push('Navegador: acceso comprador, emision, PDF y reembolso exclusivo de administracion');
  }finally{await browser.close();}
}
(async()=>{
  const ready=await(await fetch(`http://127.0.0.1:${scenario.apiPort}/demo-ready`)).json();
  assert(ready.demo&&ready.ready&&ready.case===scenario.id&&/^mxfacil_audit_ui_[a-f0-9]{12}$/.test(ready.database),'Requiere la demo aislada');
  artifacts=path.resolve(ready.artifacts,'verificacion');
  const privateRoot=path.resolve(__dirname,'../../.audit/facturacion/demo')+path.sep;
  assert(artifacts.startsWith(privateRoot));fs.mkdirSync(artifacts,{recursive:true});
  csrf=(await(await fetch(api+'/csrf-token')).json()).csrfToken;
  for(const user of scenario.users){const session=await call('/auth/login',{email:user.email,password:scenario.password},null);assert.equal(session.user.id,user.id);tokens.set(user.id,session.token);}
  checks.push('Cinco cuentas acceden con la contrasena de demostracion');
  await browserCheck();
  const raul=await income(1,1),gabriel=await income(1,2);
  assert.equal(raul.total,'236.64');assert.equal(gabriel.total,'204.00');checks.push('Pedido 1: mercancia separada 236.64 y 204.00');
  for(const supplier of [1,2]){
    const commission=await income(1,3,'PUE',{proveedor_id:supplier,evidencia:`DEMO-LIQ-00${supplier}`,concepto:scenario.commissionConcept});
    assert.equal(commission.total,'4.64');assert.equal(commission.receptor.rfc,scenario.suppliers[supplier-1].rfc);
  }
  checks.push('Dos comisiones al RFC del proveedor por 4.64 cada una');
  const duplicate=await call(`/facturacion/facturas/${raul.id}/emitir`,{});assert.equal(duplicate.uuid,raul.uuid);
  await call(`/facturacion/facturas/${raul.id}`,null,5,'GET',404);
  assert.deepEqual(await call('/facturacion/facturas',null,2),[]);checks.push('Sin duplicados y sin acceso a documentos ajenos');
  const credit=await income(2,1,'PPD');assert.equal(credit.total,'118.32');
  for(const n of [1,2]){
    const prepared=await call(`/facturacion/facturas/${credit.id}/pagos`,{monto:'59.16',referencia:`DEMO-PARCIAL-${n}`,fecha:new Date(Date.now()-1000).toISOString(),forma:'03'},4,'POST');
    const receipt=await emit(prepared);assert.equal(receipt.total,'0.00');assert.equal(receipt.pago.amount,'59.16');
    assert.equal(Number(receipt.pago.balance)-59.16,n===1?59.16:0);
  }
  await call(`/facturacion/facturas/${credit.id}/pagos`,{monto:'0.01',referencia:'DEMO-EXCESO',fecha:new Date(Date.now()-1000).toISOString(),forma:'03'},4,'POST',409);
  checks.push('Dos REP por 59.16 liquidan 118.32 y se rechaza exceder el saldo');
  const original=await income(3,1);
  await call(`/facturacion/facturas/${original.id}/relacionadas`,{operacion:'devolucion',forma:'03',evidencia:'DEMO-ANTES-DE-REEMBOLSO'},4,'POST',409);
  const pay=await call('/pagos/pedido/3');
  await call(`/pagos/${pay.id}/estado`,{estado:'reembolsado',referencia_reembolso:'DEMO-REEMB-003'},3,'PATCH');
  const prepared=await call(`/facturacion/facturas/${original.id}/relacionadas`,{operacion:'devolucion',forma:'03',evidencia:'DEMO-DEV-003'},4,'POST');
  const refund=await emit(prepared);assert.equal(refund.total,'118.32');assert.equal(refund.tipo,'E');
  const canceled=await call(`/facturacion/facturas/${refund.id}/cancelar`,{motivo:'02',evidencia:'DEMO-CANCEL-003'},4);
  assert.equal(canceled.estado,'cancelada');assert(canceled.archivos.some(file=>file.formato==='acuse'));
  checks.push('Devolucion total 118.32 y cancelacion con acuse simulado correspondiente');
  const report={case:scenario.id,checkedAt:new Date().toISOString(),database:ready.database,status:'passed',checks,documents,pending:scenario.pending};
  fs.writeFileSync(path.join(artifacts,'resultado.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:'passed',checks:checks.length,documents:documents.length,evidence:path.join(artifacts,'resultado.json')}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
