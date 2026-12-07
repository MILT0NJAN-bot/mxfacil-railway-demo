const crypto = require('node:crypto');
const pool = require('../../config/db');
const D = require('./domain');
const vault = require('./vault');
const { Facturapi, ProviderError, validateOrganization, settings } = require('./facturapi');
const { inspectXml, inspectCancellationReceipt } = require('./xml');
const FINAL = ['timbrada','prueba','cancelada'];
const ISSUED = ['timbrada','prueba'];
const STATES = ['preparacion','pendiente','verificacion',...FINAL,'cancelacion_pendiente','error'];
const publicColumns = 'id,emisor_id,usuario_id,pedido_id,tipo,origen,padre_id,serie,folio,entorno,estado,metodo,total,uuid,timbrado_en,cancelacion_estado,error_codigo,creado_en,actualizado_en';

class BillingService {
  constructor({ db = pool, provider = issuer => new Facturapi(issuer) } = {}) { this.db = db; this.provider = provider; }
  async transaction(work) {
    const conn = await this.db.getConnection();
    try { await conn.beginTransaction(); const result = await work(conn); await conn.commit(); return result; }
    catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
  }
  async event(conn, invoice, actor, action, state = null, code = null, data = null) {
    await conn.execute('INSERT INTO fiscal_evento (factura_id,actor_id,accion,estado,codigo,datos_cifrados) VALUES (?,?,?,?,?,?)',
      [invoice || null, actor || null, action, state, code, data ? vault.seal(data, `event:${invoice || 'config'}`) : null]);
  }
  async issuer(conn, issuerId, lock = false) {
    const [[row]] = await conn.execute(`SELECT e.*,p.usuario_id AS propietario_id FROM fiscal_emisor e
      LEFT JOIN proveedor p ON p.id=e.proveedor_id WHERE e.id=? ${lock ? 'FOR UPDATE OF e' : ''}`, [D.id(issuerId)]);
    if (!row) D.fail(404,'Emisor no encontrado');
    return row;
  }
  manages(user, issuer) { return user.rol === 'admin' || user.rol === 'vendedor' && issuer.propietario_id === user.id; }
  async access(conn, invoiceId, user, manage = false, lock = false) {
    if (!D.UUID.test(invoiceId || '')) D.fail(400,'Identificador de factura inválido');
    const [[row]] = await conn.execute(`SELECT * FROM fiscal_factura WHERE id=? ${lock ? 'FOR UPDATE' : ''}`, [invoiceId]);
    if (!row) D.fail(404,'Factura no encontrada');
    const issuer = await this.issuer(conn,row.emisor_id);
    if (!(this.manages(user,issuer) || !manage && row.usuario_id === user.id)) D.fail(404,'Factura no encontrada');
    return { row, issuer };
  }
  async saveProfile(user, input) {
    const value = D.profile(input);
    await this.transaction(async conn => {
      await conn.execute(`INSERT INTO fiscal_perfil (usuario_id,datos_cifrados) VALUES (?,?)
        ON DUPLICATE KEY UPDATE datos_cifrados=VALUES(datos_cifrados),actualizado_en=UTC_TIMESTAMP(3)`, [user.id,vault.seal(value,`profile:${user.id}`)]);
      await this.event(conn,null,user.id,'perfil_actualizado');
    });
    return { ...value, validacion:'formato_y_catalogos', validado_sat:false };
  }
  async profile(userId, conn = this.db) {
    const [[row]] = await conn.execute('SELECT datos_cifrados FROM fiscal_perfil WHERE usuario_id=?',[userId]);
    return row ? vault.open(row.datos_cifrados,`profile:${userId}`) : null;
  }
  async createIssuer(user, input) {
    if (user.rol !== 'admin') D.fail(403,'Solo administración configura emisores');
    const data = D.profile(input,{issuer:true});
    if (!['proveedor','plataforma'].includes(input.clase) || !['test','live'].includes(input.entorno) ||
        !/^[A-Z0-9-]{1,20}$/.test(input.serie || '') || !/^BILLING_KEY_[A-Z0-9_]{1,60}$/.test(input.secreto_ref || '') ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(input.organizacion || '')) D.fail(400,'Configuración de emisor inválida');
    const providerId = input.clase === 'proveedor' ? D.id(input.proveedor_id) : null;
    return this.transaction(async conn => {
      // Serialize all issuer creation, including the nullable platform scope.
      await conn.execute('SELECT id FROM usuario WHERE id=? FOR UPDATE',[user.id]);
      if (!providerId) {
        const [existing] = await conn.execute("SELECT id FROM fiscal_emisor WHERE clase='plataforma' AND entorno=?",[input.entorno]);
        if (existing.length) D.fail(409,'Ya existe emisor plataforma para ese ambiente');
      }
      if (providerId) {
        const [[supplier]] = await conn.execute('SELECT id,usuario_id FROM proveedor WHERE id=? FOR UPDATE',[providerId]);
        if (!supplier?.usuario_id) D.fail(409,'El proveedor necesita una cuenta responsable');
      }
      const [created] = await conn.execute(`INSERT INTO fiscal_emisor
        (proveedor_id,clase,rfc,nombre,regimen,cp,serie,entorno,organizacion,secreto_ref,revisado_por)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,[providerId,input.clase,data.rfc,data.nombre,data.regimen,data.cp,input.serie,input.entorno,input.organizacion,input.secreto_ref,user.id]);
      await this.event(conn,null,user.id,'emisor_creado',null,null,{emisor_id:created.insertId});
      return this.issuer(conn,created.insertId);
    });
  }
  async enableIssuer(user, issuerId, enabled) {
    if (user.rol !== 'admin' || typeof enabled !== 'boolean') D.fail(403,'Solo administración puede habilitar emisores');
    const issuer = await this.issuer(this.db,issuerId);
    if (enabled) {
      settings(issuer,true);
      validateOrganization(await this.provider(issuer).organization(),issuer);
    }
    await this.transaction(async conn=> {
      await conn.execute('UPDATE fiscal_emisor SET habilitado=?,actualizado_en=UTC_TIMESTAMP(3) WHERE id=?',[enabled,issuer.id]);
      await this.event(conn,null,user.id,enabled?'emisor_habilitado':'emisor_deshabilitado',null,null,{emisor_id:issuer.id});
    });
    return { habilitado:enabled };
  }
  async issuers(user) {
    const [rows] = await this.db.execute(`SELECT e.id,e.proveedor_id,e.clase,e.rfc,e.nombre,e.regimen,e.cp,e.serie,e.entorno,e.organizacion,e.habilitado
      FROM fiscal_emisor e LEFT JOIN proveedor p ON p.id=e.proveedor_id
      WHERE ?='admin' OR p.usuario_id=? ORDER BY e.id`,[user.rol,user.id]);
    return rows;
  }
  async configureProduct(user, productId, input) {
    if (user.rol !== 'admin') D.fail(403,'La clasificación fiscal requiere revisión de administración');
    const data = D.product(input);
    await this.transaction(async conn=> {
      const [[row]] = await conn.execute('SELECT id FROM producto WHERE id=? FOR UPDATE',[D.id(productId)]);
      if (!row) D.fail(404,'Producto no encontrado');
      await conn.execute(`INSERT INTO fiscal_producto (producto_id,clave_producto,clave_unidad,tratamiento,revisado_por) VALUES (?,?,?,?,?)
        ON DUPLICATE KEY UPDATE clave_producto=VALUES(clave_producto),clave_unidad=VALUES(clave_unidad),tratamiento=VALUES(tratamiento),revisado_por=VALUES(revisado_por),actualizado_en=UTC_TIMESTAMP(3)`,
      [row.id,data.clave_producto,data.clave_unidad,data.tratamiento,user.id]);
      await this.event(conn,null,user.id,'producto_clasificado',null,null,{producto_id:row.id,...data});
    }); return data;
  }
  async lockSource(conn, orderId) {
    const [[order]] = await conn.execute('SELECT * FROM pedido WHERE id=? FOR UPDATE',[D.id(orderId)]);
    if (!order) D.fail(404,'Pedido no encontrado');
    const [[payment]] = await conn.execute('SELECT * FROM pago WHERE pedido_id=? FOR UPDATE',[order.id]);
    const [items] = await conn.execute(`SELECT i.*,p.nombre,f.clave_producto,f.clave_unidad,f.tratamiento
      FROM pedido_item i JOIN producto p ON p.id=i.producto_id LEFT JOIN fiscal_producto f ON f.producto_id=i.producto_id
      WHERE i.pedido_id=? ORDER BY i.id`,[order.id]);
    const [snapshots]=await conn.execute(`SELECT s.pedido_item_id,s.clasificacion FROM fiscal_partida_pedido s
      JOIN pedido_item i ON i.id=s.pedido_item_id WHERE i.pedido_id=?`,[order.id]);
    return { order, payment, items:items.map(i=>{
      const stored=snapshots.find(s=>s.pedido_item_id===i.id)?.clasificacion;
      if (!stored) return i;
      const data=typeof stored==='string'?JSON.parse(stored):stored;
      return {...i,nombre:data.nombre,clave_producto:data.clave_producto,clave_unidad:data.clave_unidad,tratamiento:data.tratamiento};
    }) };
  }
  fingerprint(source) {
    return vault.hash({ order:[source.order.usuario_id,source.order.total,source.order.subtotal,source.order.iva,source.order.comision],
      payment:source.payment?.monto, items:source.items.map(i=>[i.id,i.proveedor_id,i.cantidad,i.precio_unitario,i.precio_base_unitario,i.iva_linea]) });
  }
  async insertDocument(conn, user, issuer, data) {
    if (!issuer.habilitado) D.fail(409,'El emisor aún no está habilitado');
    const requestHash = vault.hash(data);
    const [[prior]] = await conn.execute('SELECT * FROM fiscal_factura WHERE emisor_id=? AND entorno=? AND origen_clave=?',
      [issuer.id,issuer.entorno,data.originKey]);
    if (prior) {
      if (prior.solicitud_hash !== requestHash) D.fail(409,'La operación ya tiene una factura con datos distintos; consulta el comprobante existente');
      return prior.id;
    }
    const invoiceId = crypto.randomUUID();
    const payload = { ...data.payload, series:issuer.serie, folio_number:issuer.siguiente_folio,
      external_id:invoiceId, idempotency_key:invoiceId };
    const snapshot = { ...data, issuer:{rfc:issuer.rfc,nombre:issuer.nombre,regimen:issuer.regimen,cp:issuer.cp}, payload };
    await conn.execute(`INSERT INTO fiscal_factura
      (id,emisor_id,usuario_id,pedido_id,tipo,origen,origen_clave,padre_id,serie,folio,entorno,organizacion,secreto_ref,metodo,total,snapshot_cifrado,solicitud_hash,creado_por)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[invoiceId,issuer.id,data.recipientUser,data.orderId,payload.type,data.origin,data.originKey,data.parentId || null,
      issuer.serie,issuer.siguiente_folio,issuer.entorno,issuer.organizacion,issuer.secreto_ref,payload.payment_method || null,
      data.calculation?.total || '0.00',vault.seal(snapshot,`invoice:${invoiceId}`),requestHash,user.id]);
    await conn.execute('UPDATE fiscal_emisor SET siguiente_folio=siguiente_folio+1 WHERE id=?',[issuer.id]);
    await this.event(conn,invoiceId,user.id,'preparada','preparacion',null,{request_hash:requestHash});
    return invoiceId;
  }
  async prepareIncome(user, input) {
    const invoiceId = await this.transaction(async conn=> {
      const source = await this.lockSource(conn,input.pedido_id);
      const issuer = await this.issuer(conn,input.emisor_id,true);
      if (!(this.manages(user,issuer) || source.order.usuario_id===user.id && issuer.clase==='proveedor')) D.fail(403,'No tienes acceso a esta operación');
      if (source.order.estado==='cancelado' || !source.items.length || source.payment?.estado==='reembolsado') D.fail(409,'El pedido no permite emitir un ingreso');
      if (!source.payment || D.decimal(source.payment.monto)!==D.decimal(source.order.total)) D.fail(409,'El importe del pago no coincide con el pedido; requiere conciliación','ORDER_PAYMENT_MISMATCH');
      const method = input.metodo;
      if (!['PUE','PPD'].includes(method)) D.fail(400,'Método de pago inválido');
      D.paymentForm(input.forma,method);
      if (method==='PUE' && source.payment?.estado!=='aprobado') D.fail(409,'PUE requiere cobro completo confirmado');
      if (method==='PPD' && (!this.manages(user,issuer) || !['en_proceso','enviado','entregado'].includes(source.order.estado))) D.fail(409,'La venta a crédito requiere autorización del emisor y pedido en proceso');
      let selected, recipient, recipientUser, origin, originKey;
      if (issuer.clase==='proveedor') {
        selected = source.items.filter(i=>i.proveedor_id===issuer.proveedor_id);
        if (!selected.length) D.fail(409,'El pedido no contiene mercancía de este emisor');
        recipientUser = source.order.usuario_id;
        recipient = await this.profile(recipientUser,conn);
        origin='mercancia'; originKey=`pedido:${source.order.id}:mercancia`;
      } else {
        if (user.rol!=='admin') D.fail(403,'Solo administración prepara comisiones');
        if (method!=='PUE' || source.payment?.estado!=='aprobado') D.fail(409,'La comisión requiere cobro y liquidación documentados');
        const supplierId = D.id(input.proveedor_id);
        const [[supplier]] = await conn.execute('SELECT usuario_id FROM proveedor WHERE id=?',[supplierId]);
        recipientUser=supplier?.usuario_id;
        if (!recipientUser) D.fail(409,'Proveedor sin cuenta fiscal');
        recipient=await this.profile(recipientUser,conn);
        const [[supplierIssuer]] = await conn.execute('SELECT rfc FROM fiscal_emisor WHERE proveedor_id=? AND entorno=?',[supplierId,issuer.entorno]);
        if (!recipient || recipient.rfc!==supplierIssuer?.rfc) D.fail(409,'El perfil receptor de la comisión debe corresponder al RFC del proveedor');
        const evidence=D.text(input.evidencia,'Evidencia de liquidación',500);
        const fiscal=D.product(input.concepto || {});
        const lines=source.items.filter(i=>i.proveedor_id===supplierId);
        if (!lines.length || lines.some(i=>i.precio_base_unitario==null)) D.fail(409,'Comisión sin desglose de origen');
        const amount=lines.reduce((sum,i)=>sum+(D.decimal(i.precio_unitario)-D.decimal(i.precio_base_unitario))*BigInt(i.cantidad),0n);
        if (amount<=0n) D.fail(409,'No hay comisión facturable');
        selected=[{nombre:`Comisión por intermediación del pedido ${source.order.id}`,cantidad:1,precio_unitario:D.fixed(amount),...fiscal}];
        origin='comision'; originKey=`pedido:${source.order.id}:comision:${supplierId}`;
        input={...input,evidencia:evidence};
      }
      if (!recipient) D.fail(409,'El receptor debe guardar sus datos fiscales antes de solicitar factura');
      recipient=D.profile(recipient);
      const items=selected.map(i=> {
        D.product(i);
        return {quantity:i.cantidad,product:{description:i.nombre,product_key:i.clave_producto,unit_key:i.clave_unidad,
          price:Number(i.precio_unitario),tax_included:false,taxability:i.tratamiento==='NO_OBJETO'?'01':'02',taxes:D.taxesFor(i.tratamiento)}};
      });
      const calculation=D.calculate(items);
      if (origin==='mercancia') {
        if (selected.some(i=>i.iva_linea==null)) D.fail(409,'Pedido histórico sin desglose fiscal; requiere conciliación');
        const expected=selected.reduce((sum,i)=>sum+D.decimal(i.precio_unitario)*BigInt(i.cantidad)+D.decimal(i.iva_linea),0n);
        if (calculation.total!==D.fixed(expected)) D.fail(409,'Los impuestos del pedido no coinciden con la clasificación fiscal. Corrige la operación comercial con el responsable fiscal', 'ORDER_TAX_MISMATCH');
      }
      return this.insertDocument(conn,user,issuer,{orderId:source.order.id,recipientUser,recipient,origin,originKey,
        sourceHash:this.fingerprint(source),calculation,evidence:origin==='comision'?input.evidencia:null,
        payload:{type:'I',customer:D.customer(recipient),items,payment_method:method,payment_form:input.forma,use:recipient.uso,currency:'MXN',export:'01'}});
    });
    return this.detail(user,invoiceId);
  }
  async list(user, query={}) {
    const conditions=["(?='admin' OR f.usuario_id=? OR (p.usuario_id=? AND ?='vendedor'))"], args=[user.rol,user.id,user.id,user.rol];
    for (const [field,column] of [['pedido_id','f.pedido_id'],['emisor_id','f.emisor_id'],['cliente_id','f.usuario_id'],['folio','f.folio']]) {
      if (query[field]) {conditions.push(`${column}=?`);args.push(D.id(query[field]));}
    }
    if (query.estado) { if (!STATES.includes(query.estado)) D.fail(400,'Estado inválido'); conditions.push('f.estado=?');args.push(query.estado); }
    if (query.uuid) { if (!D.UUID.test(query.uuid)) D.fail(400,'UUID inválido'); conditions.push('f.uuid=?');args.push(query.uuid); }
    for (const [field,operator] of [['desde','>='],['hasta','<']]) if (query[field]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(query[field]) || !Number.isFinite(Date.parse(query[field]))) D.fail(400,'Fecha inválida');
      conditions.push(`f.creado_en ${operator} ${field==='hasta'?'DATE_ADD(?,INTERVAL 1 DAY)':'?'}`);args.push(query[field]);
    }
    const page=query.pagina?D.id(query.pagina):1;
    if (page>10000) D.fail(400,'Página fuera de rango');
    const [rows]=await this.db.query(`SELECT ${publicColumns.split(',').map(c=>'f.'+c).join(',')},e.nombre AS emisor_nombre
      FROM fiscal_factura f JOIN fiscal_emisor e ON e.id=f.emisor_id LEFT JOIN proveedor p ON p.id=e.proveedor_id
      WHERE ${conditions.join(' AND ')} ORDER BY f.creado_en DESC,f.id LIMIT 50 OFFSET ?`,[...args,(page-1)*50]);
    return rows;
  }
  async detail(user, invoiceId) {
    const {row,issuer}=await this.access(this.db,invoiceId,user);
    const snapshot=vault.open(row.snapshot_cifrado,`invoice:${row.id}`);
    const [events]=await this.db.execute('SELECT id,accion,estado,codigo,creado_en FROM fiscal_evento WHERE factura_id=? ORDER BY id',[row.id]);
    const [files]=await this.db.execute('SELECT formato,sha256 FROM fiscal_archivo WHERE factura_id=?',[row.id]);
    return {...Object.fromEntries(publicColumns.split(',').map(c=>[c,row[c]])),emisor_nombre:issuer.nombre,
      receptor:snapshot.recipient,conceptos:snapshot.calculation?.items || [],impuestos:snapshot.calculation?.taxes || [],
      subtotal:snapshot.calculation?.subtotal || '0.00',descuento:snapshot.calculation?.discount || '0.00',
      uso:snapshot.payload.type==='P'?'CP01':snapshot.payload.use,forma:snapshot.payload.payment_form || null,
      pago:snapshot.payment || null,relaciones:snapshot.payload.related_documents || [],
      puede_gestionar:this.manages(user,issuer),historial:events,archivos:files,validacion_sat:false};
  }
  async enqueue(user, invoiceId) {
    await this.transaction(async conn=> {
      const {row,issuer}=await this.access(conn,invoiceId,user,false,true);
      if (!issuer.habilitado) D.fail(409,'Emisor deshabilitado');
      if (row.estado==='preparacion' || row.estado==='error' && !row.enviado_en) {
        await conn.execute("UPDATE fiscal_factura SET estado='pendiente',error_codigo=NULL,siguiente_consulta=UTC_TIMESTAMP(3) WHERE id=?",[row.id]);
        await this.event(conn,row.id,user.id,'emision_solicitada','pendiente');
      }
    });
    await this.process(invoiceId);
    return this.detail(user,invoiceId);
  }
  async claim(invoiceId, force=false) {
    return this.transaction(async conn=> {
      const [[row]]=await conn.execute(`SELECT *,bloqueo_hasta>UTC_TIMESTAMP(3) AS ocupado,
        siguiente_consulta>UTC_TIMESTAMP(3) AS esperar FROM fiscal_factura WHERE id=? FOR UPDATE`,[invoiceId]);
      if (!row || row.ocupado || !force && row.esperar || !['pendiente','verificacion','cancelacion_pendiente',...(force?['cancelada',...(row.enviado_en?['error']:[])]:[])].includes(row.estado)) return null;
      const token=crypto.randomUUID();
      await conn.execute('UPDATE fiscal_factura SET bloqueo_hasta=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 120 SECOND),bloqueo_token=?,intentos=intentos+1 WHERE id=?',[token,invoiceId]);
      return {...row,bloqueo_token:token,intentos:row.intentos+1};
    });
  }
  async archive(conn, invoiceId, format, bytes) {
    const digest=vault.hash(bytes);
    const [[existing]]=await conn.execute('SELECT sha256 FROM fiscal_archivo WHERE factura_id=? AND formato=?',[invoiceId,format]);
    if (existing) { if (existing.sha256!==digest) throw new ProviderError('PAC_ARCHIVE_CHANGED',true); return; }
    await conn.execute('INSERT INTO fiscal_archivo (factura_id,formato,contenido_cifrado,sha256) VALUES (?,?,?,?)',
      [invoiceId,format,vault.seal(bytes.toString('base64'),`file:${invoiceId}:${format}`),digest]);
  }
  validateRemote(remote,row,snapshot) {
    if (!remote || typeof remote.id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(remote.id) ||
        remote.external_id!==row.id || remote.livemode!==(row.entorno==='live') || remote.type!==row.tipo ||
        remote.issuer_info?.tax_id!==snapshot.issuer.rfc || remote.customer?.tax_id!==snapshot.recipient.rfc ||
        (row.pac_id && row.pac_id!==remote.id) || !['pending','valid','canceled','failed'].includes(remote.status)) throw new ProviderError('PAC_RESPONSE_MISMATCH',true);
    if (['valid','canceled'].includes(remote.status) && (!D.UUID.test(remote.uuid || '') ||
        D.fixed(D.decimal(remote.total))!==row.total || (row.uuid && row.uuid.toLowerCase()!==remote.uuid.toLowerCase()))) throw new ProviderError('PAC_TOTAL_OR_UUID_MISMATCH',true);
    if (row.tipo==='P' && ['valid','canceled'].includes(remote.status) &&
        D.decimal(remote.total_payment_amount)!==D.decimal(snapshot.payment.amount)) throw new ProviderError('PAC_PAYMENT_MISMATCH',true);
  }
  async process(invoiceId, force=false) {
    const row=await this.claim(invoiceId,force);
    if (!row) return;
    let sent=Boolean(row.enviado_en), remote;
    try {
      const snapshot=vault.open(row.snapshot_cifrado,`invoice:${row.id}`);
      // Bind organization/key to the immutable invoice, not a later issuer edit.
      const issuer={...await this.issuer(this.db,row.emisor_id),...snapshot.issuer,entorno:row.entorno,organizacion:row.organizacion,secreto_ref:row.secreto_ref};
      const pac=this.provider(issuer);
      if (!sent) {
        if (!issuer.habilitado) D.fail(409,'Emisor deshabilitado','ISSUER_DISABLED');
        settings(issuer,true);
        validateOrganization(await pac.organization(),issuer);
        await this.transaction(async conn=> {
          const source=await this.lockSource(conn,row.pedido_id);
          if (snapshot.sourceHash!==this.fingerprint(source)) D.fail(409,'El pedido cambió; requiere revisión fiscal','ORDER_CHANGED');
          if (row.tipo==='I' && (source.order.estado==='cancelado' || source.payment.estado==='reembolsado' || row.metodo==='PUE' && source.payment.estado!=='aprobado')) D.fail(409,'La operación ya no permite emitir ingreso','ORDER_CLOSED');
          if (row.padre_id) {
            const [[parent]]=await conn.execute('SELECT estado FROM fiscal_factura WHERE id=? FOR UPDATE',[row.padre_id]);
            if (!ISSUED.includes(parent?.estado)) D.fail(409,'El comprobante relacionado ya no está vigente o requiere conciliación','PARENT_NOT_VALID');
          }
          const [updated]=await conn.execute('UPDATE fiscal_factura SET enviado_en=UTC_TIMESTAMP(3) WHERE id=? AND bloqueo_token=?',[row.id,row.bloqueo_token]);
          if (updated.affectedRows!==1) throw new ProviderError('LEASE_LOST',true);
          await this.event(conn,row.id,null,'pac_solicitud','pendiente',null,{request_hash:vault.hash(snapshot.payload)});
        });
        sent=true;
        remote=await pac.create(snapshot.payload);
      } else remote=row.pac_id?await pac.get(row.pac_id):await pac.find(row.id);
      if (!remote) throw new ProviderError('PAC_NOT_YET_FOUND',true);
      this.validateRemote(remote,row,snapshot);
      if (row.estado==='cancelada' && remote.status!=='canceled') throw new ProviderError('PAC_CANCELLATION_MISMATCH',true);
      let stamp,xml;
      if (['valid','canceled'].includes(remote.status)) {
        xml=await pac.download(remote.id,'xml'); stamp=inspectXml(xml,snapshot,remote);
      }
      const cancellation=remote.cancellation_status;
      let state=remote.status==='valid'?(row.entorno==='test'?'prueba':'timbrada'):remote.status==='canceled'?'cancelada':remote.status==='failed'?'error':'verificacion';
      if (remote.status==='valid' && ['pending','verifying'].includes(cancellation)) state='cancelacion_pendiente';
      // A lost cancellation response must not silently restore an apparently valid invoice.
      if (row.estado==='cancelacion_pendiente' && remote.status==='valid' && (!cancellation || cancellation==='none')) state='cancelacion_pendiente';
      await this.transaction(async conn=> {
        const [[current]]=await conn.execute('SELECT bloqueo_token FROM fiscal_factura WHERE id=? FOR UPDATE',[row.id]);
        if (current.bloqueo_token!==row.bloqueo_token) throw new ProviderError('LEASE_LOST',true);
        if (xml) await this.archive(conn,row.id,'xml',xml);
        await conn.execute(`UPDATE fiscal_factura SET pac_id=?,uuid=?,timbrado_en=?,estado=?,cancelacion_estado=?,error_codigo=?,
          bloqueo_hasta=NULL,bloqueo_token=NULL,siguiente_consulta=?,actualizado_en=UTC_TIMESTAMP(3) WHERE id=?`,
        [remote.id,stamp?.uuid || row.uuid,stamp?.date || row.timbrado_en,state,cancellation || null,remote.status==='failed'?'PAC_STAMP_FAILED':null,
          ['verificacion','cancelacion_pendiente'].includes(state)?new Date(Date.now()+this.backoff(row.intentos)):null,row.id]);
        await this.event(conn,row.id,null,'pac_respuesta',state,remote.status==='failed'?'PAC_STAMP_FAILED':null,
          {pac_id:remote.id,status:remote.status,uuid:stamp?.uuid || null,cancellation_status:cancellation || null});
      });
      if (stamp) {
        const [available]=await this.db.execute('SELECT formato FROM fiscal_archivo WHERE factura_id=?',[row.id]);
        const has=format=>available.some(f=>f.formato===format);
        if (!has('pdf')) {
        try {
          const pdf=await pac.download(remote.id,'pdf');
          if (pdf.subarray(0,5).toString()!=='%PDF-') throw new ProviderError('PAC_INVALID_PDF');
          await this.transaction(conn=>this.archive(conn,row.id,'pdf',pdf));
        } catch { await this.event(this.db,row.id,null,'pdf_pendiente',state,'PDF_UNAVAILABLE'); }
        }
        if (state==='cancelada' && !has('acuse')) {
          try { const receipt=await pac.download(remote.id,'cancellation_receipt/xml');
            inspectCancellationReceipt(receipt,{uuid:stamp.uuid,rfc:issuer.rfc});
            await this.transaction(conn=>this.archive(conn,row.id,'acuse',receipt));
          } catch (error) { await this.event(this.db,row.id,null,'acuse_pendiente',state,
            error.code==='PAC_RECEIPT_MISMATCH'?error.code:'RECEIPT_UNAVAILABLE'); }
        }
      }
    } catch (error) {
      const code=/^[A-Z0-9_]{1,80}$/.test(error.code || '')?error.code:'FISCAL_INTERNAL_ERROR';
      const definitive=error instanceof ProviderError && !error.uncertain && /^PAC_HTTP_4/.test(code);
      const uncertain=sent && !definitive;
      const state=row.estado==='cancelada'?'cancelada':row.estado==='cancelacion_pendiente'?'cancelacion_pendiente':uncertain?'verificacion':'error';
      await this.transaction(async conn=> {
        const [changed]=await conn.execute(`UPDATE fiscal_factura SET estado=?,error_codigo=?,enviado_en=IF(?,enviado_en,NULL),bloqueo_hasta=NULL,bloqueo_token=NULL,
          siguiente_consulta=?,actualizado_en=UTC_TIMESTAMP(3) WHERE id=? AND bloqueo_token=?`,
        [state,code,uncertain || Boolean(row.enviado_en),uncertain && state!=='cancelada' && row.intentos<12?new Date(Date.now()+this.backoff(row.intentos)):null,row.id,row.bloqueo_token]);
        if (changed.affectedRows) await this.event(conn,row.id,null,'operacion_no_confirmada',state,code);
      });
    }
  }
  backoff(attempt) { return Math.min(21600000,30000 * 2 ** Math.min(attempt,10)); }
  async reconcile(user,invoiceId) {
    const {row}=await this.access(this.db,invoiceId,user);
    if (['timbrada','prueba'].includes(row.estado)) {
      await this.db.execute("UPDATE fiscal_factura SET estado='verificacion',siguiente_consulta=UTC_TIMESTAMP(3) WHERE id=? AND estado IN ('timbrada','prueba')",[row.id]);
    }
    await this.process(row.id,true); return this.detail(user,row.id);
  }
  async download(user,invoiceId,format) {
    if (!['xml','pdf','acuse'].includes(format)) D.fail(400,'Formato inválido');
    const {row}=await this.access(this.db,invoiceId,user);
    const [[file]]=await this.db.execute('SELECT * FROM fiscal_archivo WHERE factura_id=? AND formato=?',[row.id,format]);
    if (!file) D.fail(409,'Archivo pendiente de recuperación; consulta el estado para recuperarlo');
    const bytes=Buffer.from(vault.open(file.contenido_cifrado,`file:${row.id}:${format}`),'base64');
    if (vault.hash(bytes)!==file.sha256) D.fail(500,'Integridad del archivo inválida');
    if (format==='acuse') {
      const snapshot=vault.open(row.snapshot_cifrado,`invoice:${row.id}`);
      inspectCancellationReceipt(bytes,{uuid:row.uuid,rfc:snapshot.issuer.rfc});
    }
    await this.event(this.db,row.id,user.id,'descarga_'+format);
    return {bytes,filename:`${row.entorno==='test'?'PRUEBA-':''}${format==='acuse'?'ACUSE-':''}${row.serie}-${row.folio}.${format==='pdf'?'pdf':'xml'}`};
  }
  async email(user,invoiceId) {
    const {row,issuer}=await this.access(this.db,invoiceId,user);
    if (!ISSUED.includes(row.estado)) D.fail(409,'Solo se envían documentos confirmados');
    const snapshot=vault.open(row.snapshot_cifrado,`invoice:${row.id}`);
    if (!snapshot.recipient.email) D.fail(409,'El receptor no registró correo en esta factura');
    await this.provider({...issuer,entorno:row.entorno,organizacion:row.organizacion,secreto_ref:row.secreto_ref}).email(row.pac_id,snapshot.recipient.email);
    await this.event(this.db,row.id,user.id,'correo_aceptado_por_proveedor');
    return {message:'El proveedor aceptó el envío. La entrega al buzón aún puede fallar.'};
  }
  async prepareRelated(user, invoiceId, input) {
    const existing=await this.access(this.db,invoiceId,user,true);
    const created=await this.transaction(async conn=> {
      const source=await this.lockSource(conn,existing.row.pedido_id);
      const issuer=await this.issuer(conn,existing.row.emisor_id,true);
      const {row}=await this.access(conn,invoiceId,user,true,true);
      if (!ISSUED.includes(row.estado) || row.tipo!=='I') D.fail(409,'Se requiere una factura de ingreso confirmada');
      const original=vault.open(row.snapshot_cifrado,`invoice:${row.id}`);
      const evidence=D.text(input.evidencia,'Evidencia de la operación',500);
      const [dependents]=await conn.execute("SELECT id FROM fiscal_factura WHERE padre_id=? AND estado<>'cancelada'",[row.id]);
      if (dependents.length) D.fail(409,'Resuelve los documentos relacionados antes de generar otro ajuste');
      const credit=input.operacion==='devolucion';
      if (!credit && input.operacion!=='sustitucion') D.fail(400,'Operación relacionada inválida');
      if (credit && source.payment.estado!=='reembolsado') D.fail(409,'La devolución total requiere un reembolso registrado');
      if (!credit && source.payment.estado==='reembolsado') D.fail(409,'No se sustituye un ingreso ya reembolsado por este flujo');
      let recipient=original.recipient;
      if (!credit) {
        recipient=await this.profile(row.usuario_id,conn);
        if (!recipient || recipient.rfc!==original.recipient.rfc) D.fail(409,'El cambio de RFC necesita revisión y cancelación sin relación; este flujo conserva al receptor');
        recipient=D.profile(recipient);
      }
      const payload={...original.payload,type:credit?'E':'I',customer:D.customer(recipient),
        related_documents:[{relationship:credit?'01':'04',documents:[row.uuid]}],
        ...(credit?{use:'G02',payment_method:'PUE',payment_form:D.paymentForm(input.forma,'PUE')}:{use:recipient.uso})};
      if (credit) D.profile({...recipient,uso:'G02'});
      delete payload.external_id; delete payload.idempotency_key; delete payload.series; delete payload.folio_number;
      return this.insertDocument(conn,user,issuer,{orderId:row.pedido_id,recipientUser:row.usuario_id,recipient,
        origin:credit?'devolucion':'sustitucion',originKey:`${credit?'devolucion':'sustitucion'}:${row.id}`,parentId:row.id,
        sourceHash:this.fingerprint(source),calculation:original.calculation,evidence,payload});
    });
    return this.detail(user,created);
  }
  async registerPayment(user, invoiceId, input) {
    const existing=await this.access(this.db,invoiceId,user,true);
    const reference=D.text(input.referencia,'Referencia de cobro',100);
    const amount=D.decimal(input.monto,2);
    const form=D.paymentForm(input.forma,'PUE');
    const date=D.text(input.fecha,'Fecha de cobro',40);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || Date.parse(date)>Date.now()) D.fail(400,'La fecha de cobro debe ser válida, con zona horaria y no futura');
    const created=await this.transaction(async conn=> {
      const source=await this.lockSource(conn,existing.row.pedido_id);
      const issuer=await this.issuer(conn,existing.row.emisor_id,true);
      const {row}=await this.access(conn,invoiceId,user,true,true);
      if (!ISSUED.includes(row.estado) || row.tipo!=='I' || row.metodo!=='PPD') D.fail(409,'Solo una factura PPD confirmada admite complemento');
      if (source.payment.estado==='reembolsado') D.fail(409,'El pedido fue reembolsado');
      if (!['transferencia','contra_entrega','plataforma'].includes(source.payment.metodo) && source.payment.estado!=='aprobado') D.fail(409,'El cobro digital debe estar confirmado por la pasarela');
      const original=vault.open(row.snapshot_cifrado,`invoice:${row.id}`);
      const [[prior]]=await conn.execute('SELECT * FROM fiscal_cobro WHERE factura_id=? AND referencia_hash=?',[row.id,vault.hash(reference)]);
      if (prior) {
        if (D.decimal(prior.monto)!==amount || prior.forma!==form || prior.fecha!==date) D.fail(409,'Referencia de cobro ya usada con otros datos');
        return prior.complemento_id;
      }
      const [adjustments]=await conn.execute("SELECT id FROM fiscal_factura WHERE padre_id=? AND tipo IN ('I','E') AND estado<>'cancelada'",[row.id]);
      if (adjustments.length) D.fail(409,'La factura tiene un ajuste o sustitución pendiente');
      const [payments]=await conn.execute(`SELECT c.*,f.estado FROM fiscal_cobro c JOIN fiscal_factura f ON f.id=c.complemento_id
        WHERE c.factura_id=? ORDER BY c.parcialidad`,[row.id]);
      if (payments.some(p=>!ISSUED.includes(p.estado) && p.estado!=='cancelada')) D.fail(409,'Confirma o concilia la parcialidad anterior antes de registrar otra');
      // Canceled REP stays in the ledger as received money: replacing its fiscal evidence requires review.
      if (payments.some(p=>p.estado==='cancelada')) D.fail(409,'Existe un REP cancelado; su cobro necesita sustitución fiscal antes de continuar');
      const paid=payments.reduce((sum,p)=>sum+D.decimal(p.monto),0n);
      const balance=D.decimal(row.total)-paid;
      if (amount<=0n || amount>balance) D.fail(409,'El cobro excede el saldo pendiente o no es positivo');
      // The SAT stamp has local civil time without an offset; do not reinterpret it as UTC.
      // Cash received before a known sale can be a partial payment, so preserve the actual timestamp.
      // Cumulative proration avoids losing the remaining base on the final installment.
      const taxes=original.calculation.taxes.map(t=>({type:t.type,factor:t.factor,rate:t.rate,
        withholding:Boolean(t.withholding),base:D.apiNumber(D.roundDiv(D.decimal(t.base)*(paid+amount),D.decimal(row.total))-
          D.roundDiv(D.decimal(t.base)*paid,D.decimal(row.total)))}));
      const installment=payments.length+1;
      const related={uuid:row.uuid,amount:D.apiNumber(amount),last_balance:D.apiNumber(balance),installment,
        currency:'MXN',taxability:taxes.length?'02':'01',taxes};
      const cobroId=crypto.randomUUID();
      const result=await this.insertDocument(conn,user,issuer,{orderId:row.pedido_id,recipientUser:row.usuario_id,recipient:original.recipient,
        origin:'pago',originKey:`pago:${row.id}:${vault.hash(reference)}`,parentId:row.id,sourceHash:this.fingerprint(source),
        payment:{amount:D.fixed(amount),reference,installment,balance:D.fixed(balance),date},
        payload:{type:'P',customer:D.customer(original.recipient),complements:[{type:'pago',data:[{payment_form:form,date,currency:'MXN',numOperacion:reference,related_documents:[related]}]}]}});
      await conn.execute(`INSERT INTO fiscal_cobro (id,factura_id,complemento_id,referencia_hash,referencia_cifrada,monto,forma,fecha,parcialidad,saldo_anterior,registrado_por)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,[cobroId,row.id,result,vault.hash(reference),vault.seal(reference,`payment:${cobroId}`),D.fixed(amount),form,date,installment,D.fixed(balance),user.id]);
      await this.event(conn,result,user.id,'cobro_documentado','preparacion');
      return result;
    });
    return this.detail(user,created);
  }
  async cancel(user,invoiceId,input) {
    if (!['01','02','03','04'].includes(input.motivo)) D.fail(400,'Motivo de cancelación inválido');
    if (input.motivo==='04') D.fail(422,'No hay facturación global habilitada para esta operación');
    const evidence=D.text(input.evidencia,'Justificación de cancelación',500);
    const existing=await this.access(this.db,invoiceId,user,true);
    const request=await this.transaction(async conn=> {
      await this.lockSource(conn,existing.row.pedido_id);
      const {row,issuer}=await this.access(conn,invoiceId,user,true,true);
      if (row.estado==='cancelada' || row.estado==='cancelacion_pendiente') return null;
      if (!ISSUED.includes(row.estado)) D.fail(409,'Solo se puede cancelar un comprobante confirmado');
      const [dependents]=await conn.execute("SELECT id FROM fiscal_factura WHERE padre_id=? AND origen<>'sustitucion' AND estado<>'cancelada'",[row.id]);
      if (dependents.length) D.fail(409,'Cancela primero los comprobantes relacionados');
      if (row.tipo==='P') {
        const [[current]]=await conn.execute('SELECT factura_id,parcialidad FROM fiscal_cobro WHERE complemento_id=?',[row.id]);
        const [later]=await conn.execute('SELECT id FROM fiscal_cobro WHERE factura_id=? AND parcialidad>?',[current.factura_id,current.parcialidad]);
        if (later.length) D.fail(409,'Revisa primero las parcialidades posteriores');
      }
      let substitute=null,uuid=null;
      if (input.motivo==='01') {
        const replacement=await this.access(conn,input.sustituto_id,user,true);
        if (!ISSUED.includes(replacement.row.estado) || replacement.row.padre_id!==row.id || replacement.row.origen!=='sustitucion' ||
            replacement.row.emisor_id!==row.emisor_id || replacement.row.entorno!==row.entorno) D.fail(409,'El sustituto debe estar emitido por el mismo emisor y relacionado con esta factura');
        substitute=replacement.row.id;uuid=replacement.row.uuid;
      } else if (input.sustituto_id) D.fail(400,'El sustituto solo corresponde al motivo 01');
      settings({...issuer,entorno:row.entorno,secreto_ref:row.secreto_ref},true);
      await conn.execute(`INSERT INTO fiscal_cancelacion (factura_id,motivo,sustituto_id,evidencia_cifrada,solicitado_por) VALUES (?,?,?,?,?)
        ON DUPLICATE KEY UPDATE motivo=VALUES(motivo),sustituto_id=VALUES(sustituto_id),evidencia_cifrada=VALUES(evidencia_cifrada),solicitado_por=VALUES(solicitado_por),solicitado_en=UTC_TIMESTAMP(3)`,
      [row.id,input.motivo,substitute,vault.seal(evidence,`cancel:${row.id}`),user.id]);
      await conn.execute("UPDATE fiscal_factura SET estado='cancelacion_pendiente',cancelacion_estado='verifying',siguiente_consulta=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE) WHERE id=?",[row.id]);
      await this.event(conn,row.id,user.id,'cancelacion_solicitada','cancelacion_pendiente',null,{motivo:input.motivo,sustituto_id:substitute});
      return {row,issuer,uuid};
    });
    if (request) {
      const {row,issuer,uuid}=request;
      try {
        const pac=this.provider({...issuer,entorno:row.entorno,organizacion:row.organizacion,secreto_ref:row.secreto_ref});
        const result=await pac.cancel(row.pac_id,input.motivo,uuid);
        this.validateRemote(result,row,vault.open(row.snapshot_cifrado,`invoice:${row.id}`));
        // Re-read through the authoritative retrieval operation; never trust an HTTP 200 alone.
        await this.process(row.id,true);
      } catch (error) {
        await this.event(this.db,row.id,user.id,'cancelacion_no_confirmada','cancelacion_pendiente',
          /^[A-Z0-9_]{1,80}$/.test(error.code || '')?error.code:'PAC_CANCEL_UNCERTAIN');
      }
    }
    return this.detail(user,invoiceId);
  }
  async work() {
    const [rows]=await this.db.execute(`SELECT id FROM fiscal_factura WHERE estado IN ('pendiente','verificacion','cancelacion_pendiente')
      AND siguiente_consulta IS NOT NULL AND siguiente_consulta<=UTC_TIMESTAMP(3)
      AND (bloqueo_hasta IS NULL OR bloqueo_hasta<=UTC_TIMESTAMP(3)) ORDER BY siguiente_consulta LIMIT 10`);
    for (const row of rows) await this.process(row.id);
    return rows.length;
  }
}
module.exports = { BillingService, ISSUED, STATES };
