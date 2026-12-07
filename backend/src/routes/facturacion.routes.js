const router = require('express').Router();
const auth = require('../middlewares/auth');
const wrap = require('../utils/async-route');
const { BillingService } = require('../services/facturacion/service');
const D = require('../services/facturacion/domain');

function createRouter(service = new BillingService()) {
  const r = require('express').Router();
  r.use(auth, (req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
  r.get('/catalogos',wrap(async(req,res)=>res.json(D.catalogSummary())));
  r.get('/catalogos/:tipo',wrap(async(req,res)=>{
    if (!['products','units'].includes(req.params.tipo)) D.fail(400,'Catálogo inválido');
    const q=D.text(req.query.q,'Búsqueda',100).toLocaleLowerCase('es-MX');
    const values=Object.entries(D.catalog[req.params.tipo]).filter(([key,value])=>
      key.includes(q) || String(Array.isArray(value)?value[0]:value).toLocaleLowerCase('es-MX').includes(q)).slice(0,30);
    res.json(values.map(([clave,value])=>({clave,descripcion:Array.isArray(value)?value[0]:value})));
  }));
  r.get('/perfil',wrap(async(req,res)=>res.json(await service.profile(req.user.id))));
  r.put('/perfil',wrap(async(req,res)=>res.json(await service.saveProfile(req.user,req.body))));
  r.get('/emisores',wrap(async(req,res)=>res.json(await service.issuers(req.user))));
  r.post('/emisores',wrap(async(req,res)=>{
    const row=await service.createIssuer(req.user,req.body);
    res.status(201).json({id:row.id,habilitado:row.habilitado});
  }));
  r.patch('/emisores/:id',wrap(async(req,res)=>res.json(await service.enableIssuer(req.user,req.params.id,req.body.habilitado))));
  r.put('/productos/:id',wrap(async(req,res)=>res.json(await service.configureProduct(req.user,req.params.id,req.body))));
  // Buyers discover only issuer metadata for providers actually present in their own purchase.
  r.get('/pedidos/:id/emisores',wrap(async(req,res)=>{
    const [rows]=await service.db.execute(`SELECT DISTINCT e.id,e.nombre,e.rfc,e.entorno,e.habilitado,e.proveedor_id
      FROM pedido p JOIN pedido_item i ON i.pedido_id=p.id JOIN fiscal_emisor e ON e.proveedor_id=i.proveedor_id
      WHERE p.id=? AND p.usuario_id=? ORDER BY e.id`,[D.id(req.params.id),req.user.id]);
    res.json(rows);
  }));
  r.get('/facturas',wrap(async(req,res)=>res.json(await service.list(req.user,req.query))));
  r.post('/facturas',wrap(async(req,res)=>res.status(201).json(await service.prepareIncome(req.user,req.body))));
  r.get('/facturas/:id',wrap(async(req,res)=>res.json(await service.detail(req.user,req.params.id))));
  for (const [path,handler] of [['emitir','enqueue'],['conciliar','reconcile'],['correo','email']]) {
    r.post(`/facturas/:id/${path}`,wrap(async(req,res)=>res.json(await service[handler](req.user,req.params.id))));
  }
  for (const [path,handler] of [['cancelar','cancel'],['relacionadas','prepareRelated'],['pagos','registerPayment']]) {
    r.post(`/facturas/:id/${path}`,wrap(async(req,res)=>res.json(await service[handler](req.user,req.params.id,req.body))));
  }
  r.get('/facturas/:id/archivos/:formato',wrap(async(req,res)=>{
    const result=await service.download(req.user,req.params.id,req.params.formato);
    res.setHeader('Content-Type',req.params.formato==='pdf'?'application/pdf':'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition',`attachment; filename="${result.filename}"`);
    res.send(result.bytes);
  }));
  r.use((error,req,res,next)=>{
    if (error.code==='ER_DUP_ENTRY') return res.status(409).json({message:'Ya existe un registro para esta operación fiscal'});
    if (error.code==='ER_NO_SUCH_TABLE') return res.status(503).json({message:'Facturación requiere aplicar la migración 015'});
    if (error.status) return res.status(error.status).json({message:error.message,code:/^[A-Z0-9_]{1,80}$/.test(error.code || '')?error.code:undefined});
    next(error);
  });
  return r;
}
router.use(createRouter());
module.exports = router;
module.exports.createRouter = createRouter;
