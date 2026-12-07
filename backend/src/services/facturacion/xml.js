const { SaxesParser } = require('saxes');
const D = require('./domain');
const { ProviderError } = require('./facturapi');
const CFDI = 'http://www.sat.gob.mx/cfd/4';
const TFD = 'http://www.sat.gob.mx/TimbreFiscalDigital';
const PAGOS = 'http://www.sat.gob.mx/Pagos20';
function invalid() { throw new ProviderError('PAC_XML_MISMATCH', true); }
const sameMoney = (a,b) => D.decimal(a) === D.decimal(b);
const taxCode = type => ({IVA:'002',ISR:'001'}[type]);

// Consistency check, not XSD validation or seal verification. The contracted
// provider validates XSD/catalog rules, builds the original string and signs.
function inspectXml(buffer, snapshot, remote) {
  try { return inspect(buffer,snapshot,remote); } catch { invalid(); }
}
function inspect(buffer, snapshot, remote) {
  const xml=buffer.toString('utf8');
  if(!xml.length || xml.length>5*1024*1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) invalid();
  const nodes=[],stack=[];
  const parser=new SaxesParser({xmlns:true});
  parser.on('error',invalid);
  parser.on('opentag',tag=>{
    if(stack.length>30 || nodes.length>10000) invalid();
    const attrs=Object.fromEntries(Object.values(tag.attributes).filter(a=>!a.uri).map(a=>[a.local,a.value]));
    const node={uri:tag.uri,local:tag.local,attrs,parent:stack.at(-1)};
    nodes.push(node);stack.push(node);
  });
  parser.on('closetag',()=>stack.pop());
  parser.write(xml).close();
  const children=(parent,name,uri=CFDI)=>nodes.filter(n=>n.parent===parent && n.local===name && n.uri===uri);
  const one=(parent,name,uri=CFDI)=>{
    const found=children(parent,name,uri);if(found.length!==1)invalid();return found[0];
  };
  const rootNode=one(undefined,'Comprobante'),root=rootNode.attrs;
  const issuer=one(rootNode,'Emisor').attrs,recipient=one(rootNode,'Receptor').attrs;
  const complement=one(rootNode,'Complemento'),stamp=one(complement,'TimbreFiscalDigital',TFD).attrs;
  const payload=snapshot.payload;
  if(root.Version!=='4.0' || root.TipoDeComprobante!==payload.type || root.Serie!==payload.series ||
     String(root.Folio)!==String(payload.folio_number) || issuer.Rfc!==snapshot.issuer.rfc ||
     issuer.Nombre!==snapshot.issuer.nombre || issuer.RegimenFiscal!==snapshot.issuer.regimen ||
     root.LugarExpedicion!==snapshot.issuer.cp || recipient.Rfc!==snapshot.recipient.rfc ||
     recipient.Nombre!==snapshot.recipient.nombre || recipient.RegimenFiscalReceptor!==snapshot.recipient.regimen ||
     recipient.DomicilioFiscalReceptor!==snapshot.recipient.cp || !D.UUID.test(stamp.UUID || '') ||
     stamp.UUID.toLowerCase()!==remote.uuid.toLowerCase() || stamp.Version!=='1.1' ||
     !stamp.FechaTimbrado || !stamp.SelloSAT || !stamp.NoCertificadoSAT || !stamp.RfcProvCertif ||
     !root.Sello || !root.Certificado || !root.NoCertificado || stamp.SelloCFD!==root.Sello ||
     !sameMoney(root.Total,remote.total) || root.Exportacion!=='01') invalid();
  const related=children(rootNode,'CfdiRelacionados'),expectedRelated=payload.related_documents || [];
  if(related.length!==expectedRelated.length) invalid();
  related.forEach((n,index)=>{
    const expected=expectedRelated[index],docs=children(n,'CfdiRelacionado');
    if(n.attrs.TipoRelacion!==expected.relationship || docs.length!==expected.documents.length ||
       docs.map(d=>d.attrs.UUID?.toLowerCase()).sort().join(',')!==expected.documents.map(d=>d.toLowerCase()).sort().join(',')) invalid();
  });
  function checkTaxes(parent,expected,{uri=CFDI,suffix='',global=false}={}) {
    const taxNodes=children(parent,'Impuestos'+suffix,uri);
    if(!expected.length){if(taxNodes.length)invalid();return;}
    if(taxNodes.length!==1)invalid();
    const taxNode=taxNodes[0];
    for(const withholding of [false,true]) {
      const taxes=expected.filter(t=>Boolean(t.withholding)===withholding);
      const container=children(taxNode,withholding?'Retenciones'+suffix:'Traslados'+suffix,uri);
      if(!taxes.length){if(container.length)invalid();continue;}
      if(container.length!==1)invalid();
      const entries=children(container[0],(withholding?'Retencion':'Traslado')+suffix,uri);
      if(entries.length!==taxes.length)invalid();
      const unmatched=[...entries];
      for(const tax of taxes) {
        const found=unmatched.findIndex(n=>n.attrs['Impuesto'+suffix]===taxCode(tax.type) &&
          (global && withholding || n.attrs['TipoFactor'+suffix]===tax.factor &&
           (tax.factor==='Exento' || sameMoney(n.attrs['TasaOCuota'+suffix],tax.rate))));
        if(found<0)invalid();
        const a=unmatched.splice(found,1)[0].attrs;
        if(!(global && withholding) && !sameMoney(a['Base'+suffix],global?D.fixed(D.decimal(tax.base)):tax.base))invalid();
        if(tax.factor==='Exento') {
          if(a['TasaOCuota'+suffix]!==undefined || a['Importe'+suffix]!==undefined)invalid();
        } else {
          const amount=tax.amount ?? D.fixed(D.roundDiv(D.decimal(tax.base)*D.decimal(tax.rate),D.MICRO),6);
          if(!sameMoney(a['Importe'+suffix],amount))invalid();
        }
      }
    }
    if(global)for(const withholding of [false,true]) {
      const taxes=expected.filter(t=>Boolean(t.withholding)===withholding && t.factor!=='Exento');
      const value=taxNode.attrs[withholding?'TotalImpuestosRetenidos':'TotalImpuestosTrasladados'];
      if(taxes.length && !sameMoney(value,D.fixed(taxes.reduce((sum,t)=>sum+D.decimal(t.amount),0n))))invalid();
      if(!taxes.length && value!==undefined)invalid();
    }
  }
  const concepts=children(one(rootNode,'Conceptos'),'Concepto');
  if(payload.type!=='P') {
    if(root.Moneda!=='MXN' || root.MetodoPago!==payload.payment_method || root.FormaPago!==payload.payment_form ||
       recipient.UsoCFDI!==payload.use || !sameMoney(root.SubTotal,snapshot.calculation.subtotal) ||
       !sameMoney(root.Descuento || 0,snapshot.calculation.discount) || concepts.length!==payload.items.length)invalid();
    concepts.forEach((node,index)=>{
      const a=node.attrs,item=payload.items[index],line=snapshot.calculation.items[index];
      if(a.ClaveProdServ!==item.product.product_key || a.ClaveUnidad!==item.product.unit_key ||
         a.Descripcion!==item.product.description || a.ObjetoImp!==item.product.taxability ||
         !sameMoney(a.Cantidad,item.quantity) || !sameMoney(a.ValorUnitario,item.product.price) ||
         !sameMoney(a.Importe,line.amount) || !sameMoney(a.Descuento || 0,item.discount || 0))invalid();
      checkTaxes(node,item.product.taxes.map(t=>({...t,base:line.base})));
    });
    checkTaxes(rootNode,snapshot.calculation.taxes,{global:true});
  } else {
    if(root.Moneda!=='XXX' || !sameMoney(root.Total,0) || !sameMoney(root.SubTotal,0) ||
       root.MetodoPago || root.FormaPago || recipient.UsoCFDI!=='CP01' || concepts.length!==1)invalid();
    const concept=concepts[0].attrs;
    if(concept.ClaveProdServ!=='84111506' || concept.ClaveUnidad!=='ACT' || concept.ObjetoImp!=='01' ||
       !sameMoney(concept.Cantidad,1) || !sameMoney(concept.Importe,0) || !sameMoney(concept.ValorUnitario,0))invalid();
    checkTaxes(rootNode,[]);checkTaxes(concepts[0],[]);
    const pagos=one(complement,'Pagos',PAGOS),payment=one(pagos,'Pago',PAGOS),doc=one(payment,'DoctoRelacionado',PAGOS);
    const data=payload.complements[0].data[0],expected=data.related_documents[0],a=doc.attrs;
    if(pagos.attrs.Version!=='2.0' || payment.attrs.MonedaP!=='MXN' || payment.attrs.FormaDePagoP!==data.payment_form ||
       !sameMoney(payment.attrs.Monto,expected.amount) || payment.attrs.NumOperacion!==data.numOperacion ||
       !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(payment.attrs.FechaPago || '') ||
       a.IdDocumento?.toLowerCase()!==expected.uuid.toLowerCase() || +a.NumParcialidad!==expected.installment ||
       a.MonedaDR!=='MXN' || a.ObjetoImpDR!==expected.taxability || !sameMoney(a.EquivalenciaDR,1) ||
       !sameMoney(a.ImpPagado,expected.amount) || !sameMoney(a.ImpSaldoAnt,expected.last_balance) ||
       !sameMoney(a.ImpSaldoInsoluto,D.fixed(D.decimal(expected.last_balance)-D.decimal(expected.amount))))invalid();
    checkTaxes(doc,expected.taxes,{uri:PAGOS,suffix:'DR'});
    checkTaxes(payment,expected.taxes,{uri:PAGOS,suffix:'P'});
    const totals=one(pagos,'Totales',PAGOS).attrs;
    if(!sameMoney(totals.MontoTotalPagos,expected.amount))invalid();
    for(const tax of expected.taxes.filter(t=>!t.withholding && t.type==='IVA')) {
      const rate=tax.factor==='Exento'?'Exento':Number(tax.rate)===0?'0':'16';
      if(!sameMoney(totals['TotalTrasladosBaseIVA'+rate],D.fixed(D.decimal(tax.base))))invalid();
      if(rate!=='Exento' && !sameMoney(totals['TotalTrasladosImpuestoIVA'+rate],D.fixed(D.roundDiv(D.decimal(tax.base)*D.decimal(tax.rate),D.MICRO))))invalid();
    }
  }
  return {uuid:stamp.UUID,date:stamp.FechaTimbrado,provider:stamp.RfcProvCertif,seal:root.Sello};
}
// Associates the receipt with this invoice; does not verify XMLDSig or SAT status.
function inspectCancellationReceipt(buffer, expected) {
  const reject=()=>{throw new ProviderError('PAC_RECEIPT_MISMATCH',true);};
  try {
    const xml=buffer.toString('utf8');
    if(!xml.length || xml.length>5*1024*1024 || /<!DOCTYPE|<!ENTITY/i.test(xml) || !D.UUID.test(expected.uuid || ''))reject();
    const nodes=[],stack=[];
    const parser=new SaxesParser({xmlns:true});
    parser.on('error',reject);
    parser.on('opentag',tag=>{
      if(stack.length>30 || nodes.length>10000)reject();
      const node={name:tag.local,parent:stack.at(-1),text:'',attrs:Object.fromEntries(
        Object.values(tag.attributes).filter(a=>!a.uri).map(a=>[a.local,a.value]))};
      nodes.push(node);stack.push(node);
    });
    const append=value=>{if(stack.length)stack.at(-1).text+=value;};
    parser.on('text',append);parser.on('cdata',append);parser.on('closetag',()=>stack.pop());
    parser.write(xml).close();
    const one=(parent,name)=>{const found=nodes.filter(n=>n.parent===parent && n.name===name);if(found.length!==1)reject();return found[0];};
    const root=one(undefined,'Acuse'),folios=one(root,'Folios');
    const uuid=one(folios,'UUID').text.trim(),code=one(folios,'EstatusUUID').text.trim();
    if(root.attrs.RfcEmisor!==expected.rfc || uuid.toLowerCase()!==expected.uuid.toLowerCase() || !/^\d{3}$/.test(code))reject();
    return {uuid,rfc:root.attrs.RfcEmisor,code,date:root.attrs.Fecha || null};
  } catch { reject(); }
}
module.exports={inspectXml,inspectCancellationReceipt};
