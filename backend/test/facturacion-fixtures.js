// Synthetic contract fixtures only. Never used by the application or sent to SAT.
const { randomUUID } = require('node:crypto');
const D = require('../src/services/facturacion/domain');
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
const attrs = object => Object.entries(object).map(([key,value])=>`${key}="${escape(value)}"`).join(' ');
function taxXml(taxes,{prefix='c',suffix='',global=false}={}) {
  if(!taxes.length)return '';
  const attributes={};
  if(global)for(const withholding of [false,true]) {
    const group=taxes.filter(t=>Boolean(t.withholding)===withholding && t.factor!=='Exento');
    if(group.length)attributes[withholding?'TotalImpuestosRetenidos':'TotalImpuestosTrasladados']=D.fixed(group.reduce((s,t)=>s+D.decimal(t.amount),0n));
  }
  const groups=[false,true].map(withholding=>{
    const group=taxes.filter(t=>Boolean(t.withholding)===withholding);
    if(!group.length)return '';
    const name=withholding?'Retencion':'Traslado',container=withholding?'Retenciones':'Traslados';
    return `<${prefix}:${container}${suffix}>${group.map(t=>{
      const a={['Impuesto'+suffix]:t.type==='IVA'?'002':'001'};
      if(!(global && withholding))Object.assign(a,{['Base'+suffix]:global?D.fixed(D.decimal(t.base)):t.base,['TipoFactor'+suffix]:t.factor});
      if(t.factor!=='Exento') {
        if(!(global && withholding))a['TasaOCuota'+suffix]=t.rate;
        a['Importe'+suffix]=t.amount ?? D.fixed(D.roundDiv(D.decimal(t.base)*D.decimal(t.rate),D.MICRO),6);
      }
      return `<${prefix}:${name}${suffix} ${attrs(a)}/>`;
    }).join('')}</${prefix}:${container}${suffix}>`;
  }).join('');
  return `<${prefix}:Impuestos${suffix} ${attrs(attributes)}>${groups}</${prefix}:Impuestos${suffix}>`;
}
function fixture(payload, issuer) {
  return { id:randomUUID().replaceAll('-',''), external_id:payload.external_id, livemode:false, type:payload.type,
    issuer_info:{tax_id:issuer.rfc}, customer:payload.customer, status:'valid', cancellation_status:'none',
    total:payload.type==='P'?0:Number(D.calculate(payload.items).total),
    total_payment_amount:payload.type==='P'?payload.complements[0].data[0].related_documents[0].amount:undefined,
    uuid:randomUUID(), _payload:payload, _issuer:issuer };
}
function xmlFixture(remote) {
  const p=remote._payload, issuer=remote._issuer, calc=p.type==='P'?null:D.calculate(p.items);
  const stamp=`<t:TimbreFiscalDigital ${attrs({Version:'1.1',UUID:remote.uuid,FechaTimbrado:'2026-11-16T00:00:00',RfcProvCertif:'AAA010101AAA',SelloCFD:'UFJVRUJBUw==',SelloSAT:'U0lNVUxBRE8=',NoCertificadoSAT:'00000000000000000000'})}/>`;
  const root={Version:'4.0',TipoDeComprobante:p.type,Serie:p.series,Folio:p.folio_number,Total:remote.total,
    SubTotal:calc?.subtotal || '0',Moneda:p.type==='P'?'XXX':'MXN',LugarExpedicion:issuer.cp,Exportacion:'01',Sello:'UFJVRUJBUw==',Certificado:'UFJVRUJBUw==',NoCertificado:'00000000000000000000'};
  if (p.type!=='P') Object.assign(root,{MetodoPago:p.payment_method,FormaPago:p.payment_form});
  if(calc && calc.discount!=='0.00')root.Descuento=calc.discount;
  let concepts='',payment='';
  if (p.type!=='P') concepts=p.items.map((i,index)=>`<c:Concepto ${attrs({ClaveProdServ:i.product.product_key,ClaveUnidad:i.product.unit_key,Descripcion:i.product.description,ObjetoImp:i.product.taxability,Cantidad:i.quantity,ValorUnitario:i.product.price,Importe:calc.items[index].amount,...(i.discount?{Descuento:i.discount}:{})})}>${taxXml(i.product.taxes.map(t=>({...t,base:calc.items[index].base})))}</c:Concepto>`).join('');
  else {
    const data=p.complements[0].data[0], doc=data.related_documents[0];
    concepts='<c:Concepto ClaveProdServ="84111506" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago" ValorUnitario="0" Importe="0" ObjetoImp="01"/>';
    const totals={MontoTotalPagos:doc.amount};
    for(const t of doc.taxes) {
      const rate=t.factor==='Exento'?'Exento':Number(t.rate)===0?'0':'16';
      totals['TotalTrasladosBaseIVA'+rate]=D.fixed(D.decimal(t.base));
      if(rate!=='Exento')totals['TotalTrasladosImpuestoIVA'+rate]=D.fixed(D.roundDiv(D.decimal(t.base)*D.decimal(t.rate),D.MICRO));
    }
    payment=`<p:Pagos Version="2.0"><p:Totales ${attrs(totals)}/><p:Pago ${attrs({FechaPago:data.date,FormaDePagoP:data.payment_form,MonedaP:'MXN',Monto:doc.amount,NumOperacion:data.numOperacion})}><p:DoctoRelacionado ${attrs({IdDocumento:doc.uuid,NumParcialidad:doc.installment,MonedaDR:'MXN',ObjetoImpDR:doc.taxability,EquivalenciaDR:1,ImpSaldoAnt:doc.last_balance,ImpPagado:doc.amount,ImpSaldoInsoluto:D.fixed(D.decimal(doc.last_balance)-D.decimal(doc.amount))})}>${taxXml(doc.taxes,{prefix:'p',suffix:'DR'})}</p:DoctoRelacionado>${taxXml(doc.taxes,{prefix:'p',suffix:'P'})}</p:Pago></p:Pagos>`;
  }
  const relations=(p.related_documents || []).map(r=>`<c:CfdiRelacionados TipoRelacion="${r.relationship}">${r.documents.map(id=>`<c:CfdiRelacionado UUID="${id}"/>`).join('')}</c:CfdiRelacionados>`).join('');
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" xmlns:p="http://www.sat.gob.mx/Pagos20" ${attrs(root)}>${relations}<c:Emisor ${attrs({Rfc:issuer.rfc,Nombre:issuer.nombre,RegimenFiscal:issuer.regimen})}/><c:Receptor ${attrs({Rfc:p.customer.tax_id,Nombre:p.customer.legal_name,RegimenFiscalReceptor:p.customer.tax_system,DomicilioFiscalReceptor:p.customer.address.zip,UsoCFDI:p.type==='P'?'CP01':p.use})}/><c:Conceptos>${concepts}</c:Conceptos>${calc?taxXml(calc.taxes,{global:true}):''}<c:Complemento>${payment}${stamp}</c:Complemento></c:Comprobante>`);
}
function receiptFixture(remote) {
  return Buffer.from(`<Acuse Fecha="2026-11-17T12:00:00" RfcEmisor="${escape(remote._issuer.rfc)}"><Folios><UUID>${escape(remote.uuid)}</UUID><EstatusUUID>201</EstatusUUID></Folios></Acuse>`);
}
module.exports = { fixture, xmlFixture, receiptFixture };
