const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const D=require('../src/services/facturacion/domain');
const V=require('../src/services/facturacion/vault');
const {Facturapi,validateOrganization,settings}=require('../src/services/facturacion/facturapi');
const {inspectXml,inspectCancellationReceipt}=require('../src/services/facturacion/xml');
const {fixture,xmlFixture,receiptFixture}=require('./facturacion-fixtures');
const profile={rfc:'CCC010101CCC',nombre:'RECEPTOR DE PRUEBA',regimen:'601',cp:'72000',uso:'G01'};
const item=(price,treatment='IVA16',quantity=1,discount=0)=>({quantity,discount,product:{description:'Concepto sintético',product_key:'10101501',unit_key:'H87',price,tax_included:false,taxability:treatment==='NO_OBJETO'?'01':'02',taxes:D.taxesFor(treatment)}});

test('acuse: coteja RFC y UUID; rechaza el ejemplo ajeno, XML inválido y XXE',()=>{
  const remote={uuid:crypto.randomUUID(),_issuer:{rfc:'AAA010101AAA'}};
  const receipt=receiptFixture(remote),expected={uuid:remote.uuid.toUpperCase(),rfc:remote._issuer.rfc};
  assert.equal(inspectCancellationReceipt(receipt,expected).code,'201');
  for(const bad of [
    receiptFixture({...remote,uuid:crypto.randomUUID()}),
    receiptFixture({...remote,_issuer:{rfc:'BBB010101BBB'}}),
    Buffer.from('<Acuse Prueba="true"/>'),
    Buffer.from(receipt.toString().replace('<EstatusUUID>201</EstatusUUID>','')),
    Buffer.from('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///secret">]>'+receipt.toString()),
    Buffer.from('<Acuse>'),
  ])assert.throws(()=>inspectCancellationReceipt(bad,expected),e=>e.code==='PAC_RECEIPT_MISMATCH');
});
test('catálogo SAT verificable y perfiles: RFC, CP, régimen y uso',()=>{
  assert.equal(D.catalog.sha256,'6249e37275ce164a1c4ac44e726dcd60858dac5c5604ff6c9ab06005a9199e1a');
  assert.equal(D.profile(profile).rfc,profile.rfc);
  for(const bad of [{rfc:'INVALIDO'},{cp:'1234'},{nombre:''},{regimen:'605'},{uso:'D01'},{email:'a@b'},{rfc:'AAA011332AAA'},{rfc:'XAXX010101000'}]) {
    assert.throws(()=>D.profile({...profile,...bad}));
  }
  assert.throws(()=>D.product({clave_producto:'99999999',clave_unidad:'H87',tratamiento:'IVA16'}));
  assert.throws(()=>D.product({clave_producto:'10101501',clave_unidad:'ZZZZ',tratamiento:'IVA16'}));
});
test('IVA 16, cero, exento y no objeto mantienen tratamientos distintos',()=>{
  assert.equal(D.calculate([item('100')]).total,'116.00');
  for(const type of ['IVA0','EXENTO','NO_OBJETO']) assert.equal(D.calculate([item('100',type)]).total,'100.00');
  assert.equal(D.calculate([item('100','EXENTO')]).taxes[0].factor,'Exento');
  assert.equal(D.calculate([item('100','IVA0')]).taxes[0].factor,'Tasa');
  assert.equal(D.calculate([item('100','NO_OBJETO')]).taxes.length,0);
  assert.equal(D.calculate([item('100'),item('100','IVA0'),item('100','EXENTO')]).total,'316.00');
});
test('descuentos, seis decimales, retenciones y redondeo acumulado exacto',()=>{
  assert.equal(D.calculate([item('0.29','IVA16',3)]).total,'1.01');
  assert.equal(D.calculate([item('100','IVA16',2,'10')]).total,'220.40');
  assert.equal(D.calculate([item('0.333333','IVA0',3)]).total,'1.00');
  const retained=item('100');retained.product.taxes.push({type:'ISR',factor:'Tasa',rate:0.0125,withholding:true});
  assert.equal(D.calculate([retained]).total,'114.75');
  assert.throws(()=>D.calculate([item('1','IVA16',1,'2')]));
  for(const value of ['-1','NaN','1e2','0.0000001',Infinity,{},null]) assert.throws(()=>D.decimal(value));
  assert.throws(()=>D.paymentForm('99','PUE'));assert.throws(()=>D.paymentForm('03','PPD'));
});
test('cifrado autenticado vincula los datos a usuario, factura y formato',()=>{
  process.env.BILLING_ENCRYPTION_KEY=crypto.randomBytes(32).toString('hex');
  const cipher=V.seal(profile,'profile:1');
  assert.ok(!cipher.includes(profile.rfc));assert.deepEqual(V.open(cipher,'profile:1'),profile);
  assert.throws(()=>V.open(cipher,'profile:2'));
  const parts=cipher.split('.');parts[2]=Buffer.alloc(16).toString('base64');assert.throws(()=>V.open(parts.join('.'),'profile:1'));
});
test('adaptador usa el contrato oficial, clave estable, cancelación y descarga autenticada',async()=>{
  process.env.BILLING_KEY_CONTRACT='sk_test_contract_fixture';
  const calls=[];const pac=new Facturapi({entorno:'test',secreto_ref:'BILLING_KEY_CONTRACT'},async(url,opts)=>{
    calls.push({url,opts});return new Response(JSON.stringify({data:[]}),{status:200});
  });
  await pac.create({idempotency_key:'stable',external_id:'stable'});
  await pac.find('stable');await pac.cancel('id','01','replacement');await pac.download('id','xml');
  assert.equal(calls[0].url,'https://www.facturapi.io/v2/invoices');
  assert.equal(JSON.parse(calls[0].opts.body).idempotency_key,'stable');
  assert.match(calls[1].url,/external_id=stable/);
  assert.match(calls[2].url,/motive=01&substitution=replacement/);
  assert.equal(calls[2].opts.method,'DELETE');assert.equal(calls[3].opts.redirect,'error');
  assert.equal(calls[0].opts.headers.Authorization,'Bearer sk_test_contract_fixture');
});
test('timeout, 409, 5xx, 429 y JSON inválido permanecen indeterminados',async()=>{
  process.env.BILLING_KEY_CONTRACT='sk_test_contract_fixture';
  for(const code of [409,500,429]) {
    const pac=new Facturapi({entorno:'test',secreto_ref:'BILLING_KEY_CONTRACT'},async()=>new Response('sensitive rfc',{status:code}));
    await assert.rejects(pac.create({}),e=>e.uncertain && !e.message.includes('sensitive'));
  }
  const timeout=new Facturapi({entorno:'test',secreto_ref:'BILLING_KEY_CONTRACT'},async()=>{throw new Error('ETIMEDOUT');});
  await assert.rejects(timeout.create({}),e=>e.uncertain && e.code==='PAC_NETWORK_UNCERTAIN');
  const invalid=new Facturapi({entorno:'test',secreto_ref:'BILLING_KEY_CONTRACT'},async()=>new Response('<html/>',{status:200}));
  await assert.rejects(invalid.create({}),e=>e.code==='PAC_INVALID_JSON');
  const auth=new Facturapi({entorno:'test',secreto_ref:'BILLING_KEY_CONTRACT'},async()=>new Response('{}',{status:401}));
  await assert.rejects(auth.create({}),e=>!e.uncertain && e.code==='PAC_HTTP_401');
});
test('CSD vencido, organización ajena y habilitación productiva son rechazados',()=>{
  const issuer={...profile,organizacion:'org1',entorno:'live',secreto_ref:'BILLING_KEY_CONTRACT'};
  const remote={id:'org1',legal:{tax_id:profile.rfc,legal_name:profile.nombre,tax_system:profile.regimen,address:{zip:profile.cp}},is_production_ready:true,certificate:{has_certificate:true,expires_at:'2000-01-01'}};
  assert.throws(()=>validateOrganization(remote,issuer),/CSD/);
  assert.throws(()=>validateOrganization({...remote,id:'org2'},issuer),/no coincide/);
  process.env.BILLING_KEY_CONTRACT='sk_live_contract_fixture';delete process.env.BILLING_PRODUCTION_AUTHORIZED;
  assert.throws(()=>settings(issuer,true),/autorización/);
  issuer.entorno='test';assert.throws(()=>settings(issuer),/ambiente/);
});
test('XML externo: identidad, total, UUID, namespaces, XXE y ausencia de timbre',()=>{
  const issuer={rfc:'AAA010101AAA',nombre:'EMISOR SINTETICO',regimen:'601',cp:'72000'};
  const payload={type:'I',items:[item('100')],customer:D.customer(profile),series:'TEST',folio_number:1,external_id:'test',payment_form:'03',payment_method:'PUE',use:'G01'};
  const remote=fixture(payload,issuer),snapshot={payload,issuer,recipient:profile,calculation:D.calculate(payload.items)};
  const xml=xmlFixture(remote);
  assert.equal(inspectXml(xml,snapshot,remote).uuid,remote.uuid);
  for(const modified of [xml.toString().replace('AAA010101AAA','BBB010101BBB'),xml.toString().replace('Total="116"','Total="999"'),
    xml.toString().replace('http://www.sat.gob.mx/cfd/4','http://evil.invalid'),xml.toString().replace(/<t:TimbreFiscalDigital[^>]+\/>/,''),
    xml.toString().replace('Importe="16.000000"','Importe="1.000000"'),
    xml.toString().replace('TotalImpuestosTrasladados="16.00"','TotalImpuestosTrasladados="15.00"'),
    xml.toString().replace('TasaOCuota="0.16"','TasaOCuota="0"'),
    xml.toString().replace('Exportacion="01"','Exportacion="02"'),
    '<!DOCTYPE x [<!ENTITY foo SYSTEM "file:///etc/passwd">]>'+xml.toString()]) {
    assert.throws(()=>inspectXml(Buffer.from(modified),snapshot,remote));
  }
});

test('XML coteja CFDI relacionados y rechaza relaciones agregadas o UUID diferente',()=>{
  const issuer={rfc:'AAA010101AAA',nombre:'EMISOR SINTETICO',regimen:'601',cp:'72000'};
  const parent='00000000-0000-4000-8000-000000000001';
  const payload={type:'E',items:[item('100')],customer:D.customer(profile),series:'TEST',folio_number:2,external_id:'test',payment_form:'03',payment_method:'PUE',use:'G02',related_documents:[{relationship:'01',documents:[parent]}]};
  const remote=fixture(payload,issuer),snapshot={payload,issuer,recipient:profile,calculation:D.calculate(payload.items)};
  const xml=xmlFixture(remote);
  assert.equal(inspectXml(xml,snapshot,remote).uuid,remote.uuid);
  assert.throws(()=>inspectXml(Buffer.from(xml.toString().replace(parent,'00000000-0000-4000-8000-000000000002')),snapshot,remote));
  assert.throws(()=>inspectXml(Buffer.from(xml.toString().replace('TipoRelacion="01"','TipoRelacion="04"')),snapshot,remote));
});
