import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { http, httpDownload } from '../utils/api';
import './Facturacion.css';

const labels = { preparacion:'En preparación', pendiente:'Pendiente de timbrado', verificacion:'Pendiente de verificación',
  timbrada:'Timbrada', prueba:'Prueba · sin validez fiscal', cancelacion_pendiente:'En proceso de cancelación', cancelada:'Cancelada', error:'Con error' };
const blankProfile = { rfc:'', nombre:'', regimen:'', cp:'', uso:'', email:'' };
const cancellationLabels={verifying:'En verificación',pending:'Pendiente de respuesta',accepted:'Aceptada',rejected:'Rechazada',expired:'Solicitud expirada'};
const money = value => Number(value).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
function Field({ label, children, ...props }) {
  return <label className="billing-field"><span>{label}</span>{children || <input {...props}/>}</label>;
}
function Options({ value, onChange, values, required = true, ...props }) {
  return <select value={value} onChange={e=>onChange(e.target.value)} required={required} {...props}>
    <option value="">Selecciona</option>{Object.entries(values || {}).map(([code,item])=>
      <option key={code} value={code}>{code} · {typeof item==='string'?item:item.label}</option>)}
  </select>;
}

function ProfileForm({ value, catalog, save, busy }) {
  const [form,setForm] = useState(value || blankProfile);
  const change = (key,value) => setForm(f=>({...f,[key]:value,...(key==='regimen'?{uso:''}:{})}));
  const uses = Object.fromEntries(Object.entries(catalog?.uses || {}).filter(([code,u])=>u.regimes.includes(form.regimen) && !['CP01','CN01'].includes(code)));
  const rfcValid = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(form.rfc);
  return <form onSubmit={e=>{e.preventDefault();save(form);}} className="billing-form">
    <div className="billing-grid">
      <Field label="RFC" required maxLength={13} value={form.rfc} onChange={e=>change('rfc',e.target.value.toUpperCase())}
        pattern="[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}" aria-invalid={form.rfc && !rfcValid ? true : undefined}/>
      <Field label="Nombre o razón social" required maxLength={254} value={form.nombre} onChange={e=>change('nombre',e.target.value)}/>
      <Field label="Régimen fiscal"><Options value={form.regimen} onChange={v=>change('regimen',v)} values={catalog?.regimes}/></Field>
      <Field label="Código postal fiscal" required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} value={form.cp} onChange={e=>change('cp',e.target.value)}/>
      <Field label="Uso de CFDI"><Options value={form.uso} onChange={v=>change('uso',v)} values={uses}/></Field>
      <Field label="Correo para recibir comprobantes (opcional)" type="email" maxLength={254} value={form.email} onChange={e=>change('email',e.target.value)}/>
    </div>
    {form.rfc && !rfcValid && <p className="billing-error">Revisa el formato de tu RFC.</p>}
    <p className="billing-muted">Escribe tus datos como aparecen en tu información fiscal. Guardarlos comprueba formato y catálogos; la validación ante el SAT ocurre durante el proceso fiscal.</p>
    <button disabled={busy} className="btn-primary">Guardar datos fiscales</button>
  </form>;
}

function PrepareForm({ order, issuers, catalog, user, prepare, findIssuers, busy }) {
  const [form,setForm] = useState({pedido_id:order || '',emisor_id:'',metodo:'PUE',forma:'',proveedor_id:'',evidencia:'',
    concepto:{clave_producto:'',clave_unidad:'',tratamiento:''}});
  const set=(key,value)=>setForm(f=>({...f,[key]:value}));
  const issuer=issuers.find(i=>String(i.id)===form.emisor_id);
  const management=['admin','vendedor'].includes(user.rol);
  return <form className="billing-form" onSubmit={e=>{e.preventDefault();prepare(form);}}>
    <div className="billing-grid">
      <Field label="Número de pedido" type="number" min="1" required value={form.pedido_id} onChange={e=>set('pedido_id',e.target.value)}/>
      <button type="button" className="btn-secondary" disabled={busy || !form.pedido_id} onClick={()=>findIssuers(form.pedido_id)}>Consultar proveedores de mi compra</button>
      <Field label="Emisor de la factura"><select required value={form.emisor_id} onChange={e=>set('emisor_id',e.target.value)}>
        <option value="">Selecciona el emisor</option>{issuers.map(i=><option key={i.id} value={i.id} disabled={!i.habilitado}>
          {i.nombre} · {i.entorno==='test'?'Pruebas':'Producción'}{!i.habilitado?' · pendiente de configuración':''}</option>)}
      </select></Field>
      <Field label="Método de pago"><select value={form.metodo} onChange={e=>{set('metodo',e.target.value);set('forma',e.target.value==='PPD'?'99':'');}}>
        <option value="PUE">PUE · pago completo confirmado</option>{management && <option value="PPD">PPD · pago diferido o parcial</option>}
      </select></Field>
      <Field label="Forma de pago comprobada"><Options value={form.forma} onChange={v=>set('forma',v)} values={Object.fromEntries(
        Object.entries(catalog?.payment_forms || {}).filter(([key])=>form.metodo==='PPD'?key==='99':!['99','30'].includes(key)))}/></Field>
    </div>
    {issuer?.clase==='plataforma' && <fieldset><legend>Comisión al proveedor</legend><div className="billing-grid">
      <Field label="ID del proveedor receptor" type="number" min="1" required value={form.proveedor_id} onChange={e=>set('proveedor_id',e.target.value)}/>
      <Field label="Evidencia de liquidación" required maxLength={500} value={form.evidencia} onChange={e=>set('evidencia',e.target.value)}/>
      <ConceptFields value={form.concepto} set={v=>set('concepto',v)}/>
    </div><p>La comisión se factura al proveedor. La mercancía la factura cada proveedor al comprador.</p></fieldset>}
    <p className="billing-muted">Se preparará un comprobante con los importes del pedido. Podrás revisar los datos antes de enviarlo a emisión.</p>
    <button className="btn-primary" disabled={busy}>Preparar factura</button>
  </form>;
}

function ConceptFields({ value, set }) {
  return <>
    <Field label="Clave SAT de producto o servicio" required pattern="[0-9]{8}" maxLength={8} value={value.clave_producto} onChange={e=>set({...value,clave_producto:e.target.value})}/>
    <Field label="Clave SAT de unidad" required maxLength={5} value={value.clave_unidad} onChange={e=>set({...value,clave_unidad:e.target.value.toUpperCase()})}/>
    <Field label="Tratamiento fiscal"><Options value={value.tratamiento} onChange={v=>set({...value,tratamiento:v})}
      values={{IVA16:'IVA 16%',IVA0:'IVA tasa 0%',EXENTO:'Exento de IVA',NO_OBJETO:'No objeto de impuesto'}}/></Field>
  </>;
}

function AdminConfiguration({ catalog, issuers, act, busy, token }) {
  const [issuer,setIssuer] = useState({clase:'proveedor',proveedor_id:'',rfc:'',nombre:'',regimen:'',cp:'',serie:'',entorno:'test',organizacion:'',secreto_ref:''});
  const [product,setProduct] = useState({id:'',clave_producto:'',clave_unidad:'',tratamiento:''});
  const [search,setSearch]=useState({tipo:'products',q:''});
  const [results,setResults]=useState([]);
  const [searchError,setSearchError]=useState('');
  const change=(key,value)=>setIssuer(f=>({...f,[key]:value}));
  async function lookup(e) {
    e.preventDefault();setSearchError('');
    try {setResults(await http(`/facturacion/catalogos/${search.tipo}?q=${encodeURIComponent(search.q)}`,{},token));}
    catch(error){setSearchError(error.message);}
  }
  return <details className="billing-card"><summary>Configuración fiscal de administración</summary>
    <h3>Emisores</h3><p>Crea una organización en Facturapi por RFC. Esa organización tiene ambientes de pruebas y producción; registra aquí cada ambiente por separado. Los CSD se cargan directamente en Facturapi.</p>
    <form onSubmit={e=>{e.preventDefault();act('/emisores',issuer,'POST');}} className="billing-form"><div className="billing-grid">
      <Field label="Tipo de emisor"><select value={issuer.clase} onChange={e=>change('clase',e.target.value)}><option value="proveedor">Proveedor de mercancía</option><option value="plataforma">Comercio Fácil · comisiones</option></select></Field>
      {issuer.clase==='proveedor' && <Field label="ID de proveedor" required type="number" min="1" value={issuer.proveedor_id} onChange={e=>change('proveedor_id',e.target.value)}/>}
      <Field label="RFC emisor" required maxLength={13} value={issuer.rfc} onChange={e=>change('rfc',e.target.value.toUpperCase())}/>
      <Field label="Razón social emisora" required value={issuer.nombre} onChange={e=>change('nombre',e.target.value)}/>
      <Field label="Régimen emisor"><Options value={issuer.regimen} onChange={v=>change('regimen',v)} values={catalog?.regimes}/></Field>
      <Field label="CP de expedición" required pattern="[0-9]{5}" value={issuer.cp} onChange={e=>change('cp',e.target.value)}/>
      <Field label="Serie" required pattern="[A-Z0-9-]{1,20}" value={issuer.serie} onChange={e=>change('serie',e.target.value.toUpperCase())}/>
      <Field label="Ambiente"><select value={issuer.entorno} onChange={e=>change('entorno',e.target.value)}><option value="test">Pruebas</option><option value="live">Producción (requiere habilitación)</option></select></Field>
      <Field label="ID de organización Facturapi" required value={issuer.organizacion} onChange={e=>change('organizacion',e.target.value)}/>
      <Field label="Nombre de variable del secreto (BILLING_KEY_…)" required pattern="BILLING_KEY_[A-Z0-9_]+" value={issuer.secreto_ref} onChange={e=>change('secreto_ref',e.target.value)}/>
    </div><button className="btn-primary" disabled={busy}>Registrar emisor deshabilitado</button></form>
    <ul className="billing-issuer-list">{issuers.map(i=><li key={i.id}><span>{i.nombre} · {i.rfc} · {i.entorno==='test'?'Pruebas':'Producción'}</span>
      <button className="btn-secondary" disabled={busy} onClick={()=>{
        if (window.confirm(`${i.habilitado?'Deshabilitar':'Verificar configuración y habilitar'} a ${i.nombre}?`)) act(`/emisores/${i.id}`,{habilitado:!i.habilitado},'PATCH');
      }}>{i.habilitado?'Deshabilitar':'Verificar y habilitar'}</button></li>)}</ul>
    <h3>Clasificación de productos</h3>
    <form className="billing-form" onSubmit={e=>{e.preventDefault();act(`/productos/${product.id}`,product,'PUT');}}>
      <div className="billing-grid"><Field label="ID de producto" required type="number" min="1" value={product.id} onChange={e=>setProduct({...product,id:e.target.value})}/>
        <ConceptFields value={product} set={setProduct}/></div><button className="btn-primary" disabled={busy}>Guardar clasificación revisada</button>
    </form>
    <form className="billing-toolbar" onSubmit={lookup}>
      <Field label="Buscar en catálogo SAT"><input required maxLength={100} value={search.q} onChange={e=>setSearch({...search,q:e.target.value})}/></Field>
      <Field label="Catálogo"><select value={search.tipo} onChange={e=>setSearch({...search,tipo:e.target.value})}><option value="products">Productos y servicios</option><option value="units">Unidades</option></select></Field>
      <button className="btn-secondary">Buscar claves</button>
    </form>{searchError && <p role="alert">{searchError}</p>}
    <ul>{results.map(r=><li key={r.clave}><strong>{r.clave}</strong> · {r.descripcion}</li>)}</ul>
  </details>;
}

function InvoiceDetail({ invoice, invoices, busy, action, download, catalog }) {
  const [operation,setOperation]=useState('');
  const [form,setForm]=useState({motivo:'02',sustituto_id:'',evidencia:'',referencia:'',fecha:'',monto:'',forma:''});
  const set=(key,value)=>setForm(f=>({...f,[key]:value}));
  const issued=['timbrada','prueba'].includes(invoice.estado);
  const state=labels[invoice.estado];
  function submit(e) {
    e.preventDefault();
    const bodies={cancelar:form,pagos:form,relacionadas:{...form,operacion:form.operacion || 'devolucion'}};
    if (!window.confirm('¿Confirmar esta operación sobre el comprobante seleccionado?')) return;
    action(operation,bodies[operation]);
  }
  return <section className="billing-card billing-detail" aria-label="Detalle de factura">
    <div className="billing-heading"><div><p className="billing-eyebrow">{invoice.tipo==='P'?'Complemento de pago':invoice.tipo==='E'?'Nota de crédito':'Factura'} · Pedido #{invoice.pedido_id}</p>
      <h2>{invoice.serie} {invoice.folio}</h2></div><span className={'billing-badge '+invoice.estado}>{state}</span></div>
    {invoice.entorno==='test' && <p className="billing-notice">Documento del ambiente de pruebas. No tiene validez fiscal.</p>}
    <dl className="billing-meta"><div><dt>Emisor</dt><dd>{invoice.emisor_nombre}</dd></div><div><dt>Receptor</dt><dd>{invoice.receptor.nombre} · {invoice.receptor.rfc}</dd></div>
      <div><dt>Total del comprobante</dt><dd>{money(invoice.total)}</dd></div><div><dt>Folio fiscal</dt><dd>{invoice.uuid || 'Todavía no disponible'}</dd></div>
      <div><dt>Datos fiscales del receptor</dt><dd>Régimen {invoice.receptor.regimen} · CP {invoice.receptor.cp} · Uso {invoice.uso}</dd></div>
      {invoice.metodo && <div><dt>Pago</dt><dd>{invoice.metodo} · Forma {invoice.forma}</dd></div>}</dl>
    {invoice.pago && <div className="billing-notice"><strong>Pago recibido: {money(invoice.pago.amount)}</strong>
      <p>Parcialidad {invoice.pago.installment} · Saldo anterior {money(invoice.pago.balance)} · Saldo restante {money(Number(invoice.pago.balance)-Number(invoice.pago.amount))}</p>
      <p>Referencia: {invoice.pago.reference} · {new Date(invoice.pago.date).toLocaleString('es-MX')}</p>
      <p>El total del CFDI de pago es cero; el importe recibido se documenta en su complemento.</p></div>}
    <div className="billing-table-wrap"><table><thead><tr><th>Concepto</th><th>Cantidad</th><th>Importe antes de impuestos</th></tr></thead>
      <tbody>{invoice.conceptos.map((c,index)=><tr key={index}><td>{c.product.description}<small>Clave {c.product.product_key} · Unidad {c.product.unit_key}</small></td><td>{c.quantity}</td><td>{money(c.amount)}</td></tr>)}</tbody></table></div>
    {invoice.tipo!=='P' && <dl className="billing-meta"><div><dt>Subtotal</dt><dd>{money(invoice.subtotal)}</dd></div>
      {Number(invoice.descuento)>0 && <div><dt>Descuento</dt><dd>{money(invoice.descuento)}</dd></div>}
      {invoice.impuestos.map((t,index)=><div key={index}><dt>{t.withholding?'Retención':'Traslado'} {t.type} · {t.factor==='Exento'?'Exento':`${Number(t.rate)*100}%`}</dt><dd>{t.factor==='Exento'?'Sin importe de impuesto':money(t.amount)} · Base {money(t.base)}</dd></div>)}</dl>}
    {invoice.relaciones?.map((r,index)=><p key={index} className="billing-muted">Relación {r.relationship}: {r.documents.join(', ')}</p>)}
    {invoice.entorno==='live' && invoice.uuid && <p className="billing-muted">El estado se consulta con el proveedor de facturación. También puedes <a href="https://wwwmat.sat.gob.mx/aplicacion/80523/verifica-tus-facturas-electronicas" target="_blank" rel="noreferrer">verificar el comprobante en el SAT</a>.</p>}
    <div className="billing-actions">
      {['preparacion','error'].includes(invoice.estado) && <button className="btn-primary" disabled={busy} onClick={()=>{
        if (window.confirm(invoice.entorno==='test'?'¿Enviar este documento al ambiente de pruebas?':'¿Emitir este CFDI real con los datos revisados?')) action('emitir');
      }}>Solicitar emisión{invoice.entorno==='test'?' de prueba':''}</button>}
      {invoice.estado!=='preparacion' && <button className="btn-secondary" disabled={busy} onClick={()=>action('conciliar')}>Consultar estado y recuperar archivos</button>}
      {invoice.archivos.map(f=><button className="btn-secondary" key={f.formato} disabled={busy} onClick={()=>download(f.formato)}>Descargar {f.formato.toUpperCase()}</button>)}
      {issued && invoice.receptor.email && <button className="btn-secondary" disabled={busy} onClick={()=>{
        if (window.confirm('¿Enviar XML y PDF al correo del receptor?')) action('correo');
      }}>Enviar por correo</button>}
    </div>
    {invoice.error_codigo && <p className="billing-error">No se pudo confirmar la operación ({invoice.error_codigo}). Consulta el estado; una respuesta incierta requiere conciliación antes de otro intento.</p>}
    {invoice.cancelacion_estado && invoice.cancelacion_estado!=='none' && <p>Respuesta de cancelación: <strong>{cancellationLabels[invoice.cancelacion_estado] || 'Pendiente de revisión'}</strong></p>}
    {invoice.puede_gestionar && issued && <details><summary>Operaciones del emisor</summary>
      <Field label="Operación"><select value={operation} onChange={e=>setOperation(e.target.value)}>
        <option value="">Selecciona</option><option value="cancelar">Solicitar cancelación</option>
        {invoice.tipo==='I' && <option value="relacionadas">Devolución total o sustitución</option>}
        {invoice.tipo==='I' && invoice.metodo==='PPD' && <option value="pagos">Registrar cobro y preparar complemento</option>}
      </select></Field>
      {operation && <form className="billing-form" onSubmit={submit}><div className="billing-grid">
        {operation==='cancelar' && <><Field label="Motivo"><Options value={form.motivo} onChange={v=>set('motivo',v)} values={{'01':'Errores con relación','02':'Errores sin relación','03':'No se realizó la operación'}}/></Field>
          {form.motivo==='01' && <Field label="Factura sustituta confirmada"><select required value={form.sustituto_id} onChange={e=>set('sustituto_id',e.target.value)}><option value="">Selecciona</option>
            {invoices.filter(i=>i.padre_id===invoice.id && ['timbrada','prueba'].includes(i.estado)).map(i=><option key={i.id} value={i.id}>{i.serie} {i.folio} · {i.uuid}</option>)}
          </select></Field>}</>}
        {operation==='relacionadas' && <Field label="Tipo de ajuste"><select value={form.operacion || 'devolucion'} onChange={e=>set('operacion',e.target.value)}><option value="devolucion">Devolución total con reembolso registrado</option><option value="sustitucion">Sustituir con datos fiscales actualizados</option></select></Field>}
        {operation==='pagos' && <><Field label="Importe recibido" required type="number" step="0.01" min="0.01" value={form.monto} onChange={e=>set('monto',e.target.value)}/>
          <Field label="Referencia del cobro" required maxLength={100} value={form.referencia} onChange={e=>set('referencia',e.target.value)}/>
          <Field label="Fecha y hora de cobro (con zona, ej. 2026-11-16T12:00:00-06:00)" required value={form.fecha} onChange={e=>set('fecha',e.target.value)}/></>}
        {operation!=='cancelar' && !(operation==='relacionadas' && form.operacion==='sustitucion') && <Field label="Forma de pago del movimiento"><Options value={form.forma} onChange={v=>set('forma',v)} values={Object.fromEntries(Object.entries(catalog.payment_forms).filter(([k])=>!['99','30'].includes(k)))}/></Field>}
        {operation!=='pagos' && <Field label="Justificación y referencia de evidencia" required maxLength={500} value={form.evidencia} onChange={e=>set('evidencia',e.target.value)}/>}
      </div><button disabled={busy} className="btn-primary">{operation==='cancelar'?'Solicitar cancelación':'Preparar comprobante relacionado'}</button></form>}
    </details>}
    <details><summary>Historial de operaciones</summary><ol className="billing-history">{invoice.historial.map(e=><li key={e.id}>
      <time>{new Date(e.creado_en).toLocaleString('es-MX')}</time> · {e.accion}{e.estado?' · '+labels[e.estado]:''}{e.codigo?' · '+e.codigo:''}
    </li>)}</ol></details>
  </section>;
}

export default function Facturacion({ token, user }) {
  const [params]=useSearchParams();
  const order=params.get('pedido_id') || '';
  const [data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [filters,setFilters]=useState({pedido_id:order,estado:'',emisor_id:'',folio:'',uuid:'',cliente_id:'',desde:'',hasta:''});
  const [applied,setApplied]=useState({pedido_id:order});
  const [invoice,setInvoice]=useState(null),[purchaseIssuers,setPurchaseIssuers]=useState([]);
  const query=new URLSearchParams(Object.entries(applied).filter(([,v])=>v)).toString();
  const load=useCallback(async()=>{
    const [catalog,profile,invoices,issuers]=await Promise.all([
      http('/facturacion/catalogos',{},token),http('/facturacion/perfil',{},token),
      http('/facturacion/facturas?'+query,{},token),http('/facturacion/emisores',{},token)]);
    return {catalog,profile,invoices,issuers};
  },[token,query]);
  const reload=async()=>setData(await load());
  useEffect(()=>{let active=true;load().then(result=>{if(active)setData(result);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[load]);
  async function run(work) {
    setBusy(true);setError('');setNotice('');
    try {await work();} catch(e){setError(e.message);} finally{setBusy(false);}
  }
  async function act(path,body,method='POST') {
    await run(async()=>{const result=await http('/facturacion'+path,{method,body:JSON.stringify(body)},token);
      if (result.id && result.estado) {setInvoice(result);setNotice(labels[result.estado]);}
      else setNotice(result.message || 'Datos guardados.');
      await reload();});
  }
  async function select(id) {await run(async()=>setInvoice(await http('/facturacion/facturas/'+id,{},token)));}
  async function findIssuers(id) {await run(async()=>{const rows=await http(`/facturacion/pedidos/${id}/emisores`,{},token);setPurchaseIssuers(rows);
    if (!rows.length) setNotice('Los proveedores del pedido aún no tienen un emisor fiscal configurado.');});}
  return <div className="billing-page">
    <header className="billing-heading"><div><p className="billing-eyebrow">Comercio Fácil México</p><h1>Facturación</h1><p>Datos fiscales, comprobantes y seguimiento de tus solicitudes.</p></div>
      <span className="billing-version">CFDI 4.0</span></header>
    {error && <p className="billing-error" role="alert">{error}</p>}{notice && <p className="billing-notice" role="status">{notice}</p>}
    {busy && <p role="status">Procesando solicitud…</p>}
    {!data ? <button className="btn-secondary" onClick={()=>run(reload)} disabled={busy}>Cargar facturación</button> : <>
      <details className="billing-card" open={!data.profile}><summary>Mis datos fiscales</summary>
        <ProfileForm key={JSON.stringify(data.profile)} value={data.profile} catalog={data.catalog} busy={busy} save={v=>act('/perfil',v,'PUT')}/>
      </details>
      <details className="billing-card" open={Boolean(order)}><summary>Preparar una factura de pedido</summary>
        <PrepareForm key={order} order={order} issuers={[...new Map([...data.issuers,...purchaseIssuers].map(i=>[i.id,i])).values()]} catalog={data.catalog} user={user} busy={busy} findIssuers={findIssuers} prepare={v=>act('/facturas',v)}/>
      </details>
      <section className="billing-card"><h2>Comprobantes</h2>
        <form className="billing-toolbar" onSubmit={e=>{e.preventDefault();setApplied(filters);}}>
          <Field label="Pedido" type="number" min="1" value={filters.pedido_id} onChange={e=>setFilters({...filters,pedido_id:e.target.value})}/>
          <Field label="Estado"><Options required={false} value={filters.estado} onChange={v=>setFilters({...filters,estado:v})} values={labels}/></Field>
          <Field label="Folio" type="number" min="1" value={filters.folio} onChange={e=>setFilters({...filters,folio:e.target.value})}/>
          <Field label="UUID" value={filters.uuid} onChange={e=>setFilters({...filters,uuid:e.target.value})}/>
          {user.rol!=='cliente' && <><Field label="ID emisor" type="number" min="1" value={filters.emisor_id} onChange={e=>setFilters({...filters,emisor_id:e.target.value})}/>
            <Field label="ID cliente" type="number" min="1" value={filters.cliente_id} onChange={e=>setFilters({...filters,cliente_id:e.target.value})}/></>}
          <Field label="Desde" type="date" value={filters.desde} onChange={e=>setFilters({...filters,desde:e.target.value})}/>
          <Field label="Hasta" type="date" value={filters.hasta} onChange={e=>setFilters({...filters,hasta:e.target.value})}/>
          <button disabled={busy} className="btn-secondary">Buscar comprobantes</button>
        </form>
        {!data.invoices.length ? <p className="billing-muted">No hay comprobantes para estos filtros.</p> : <div className="billing-table-wrap"><table>
          <thead><tr><th>Folio / pedido</th><th>Emisor</th><th>Estado</th><th>Total</th><th><span className="sr-only">Acción</span></th></tr></thead>
          <tbody>{data.invoices.map(i=><tr key={i.id}><td><strong>{i.serie} {i.folio}</strong><small>Pedido #{i.pedido_id} · {i.tipo}</small></td>
            <td>{i.emisor_nombre}</td><td><span className={'billing-badge '+i.estado}>{labels[i.estado]}</span></td><td>{money(i.total)}</td>
            <td><button className="btn-secondary" disabled={busy} onClick={()=>select(i.id)}>Ver {i.serie} {i.folio}</button></td></tr>)}</tbody>
        </table></div>}
        <div className="billing-actions"><button className="btn-secondary" disabled={busy || (applied.pagina || 1)<=1} onClick={()=>setApplied(a=>({...a,pagina:(a.pagina || 1)-1}))}>Anterior</button>
          <span>Página {applied.pagina || 1}</span><button className="btn-secondary" disabled={busy || data.invoices.length<50} onClick={()=>setApplied(a=>({...a,pagina:(a.pagina || 1)+1}))}>Siguiente</button></div>
      </section>
      {invoice && <InvoiceDetail key={invoice.id} invoice={invoice} invoices={data.invoices} catalog={data.catalog} busy={busy}
        action={(op,body={})=>act(`/facturas/${invoice.id}/${op}`,body)} download={format=>run(()=>httpDownload(`/facturacion/facturas/${invoice.id}/archivos/${format}`,token))}/>}
      {user.rol==='admin' && <AdminConfiguration catalog={data.catalog} issuers={data.issuers} token={token} act={act} busy={busy}/>}
      <p className="billing-muted">Catálogos consultados: {data.catalog.as_of}. La factura de mercancía corresponde al proveedor; la comisión se factura por separado al proveedor.</p>
    </>}
  </div>;
}
