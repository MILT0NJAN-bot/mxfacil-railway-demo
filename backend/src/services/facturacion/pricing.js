const D = require('./domain');
const enabled = () => process.env.BILLING_TAX_PRICING_ENABLED === 'true';
async function classify(conn, products) {
  if (!enabled() || !products.length) return products;
  const [rows] = await conn.query('SELECT * FROM fiscal_producto WHERE producto_id IN (?)',[products.map(p=>p.id)]);
  return products.map(p=>({...p,fiscal:rows.find(r=>r.producto_id===p.id) || null}));
}
async function decorate(conn, products) {
  if (!enabled()) return products;
  return (await classify(conn,products)).map(({fiscal,...p})=>({...p,fiscal_pricing:true,
    fiscal_tratamiento:fiscal?.tratamiento || null,fiscal_iva:fiscal?.tratamiento==='IVA16'?16:0,fiscal_bloqueado:!fiscal}));
}
function lineTax(groups, product, netCents) {
  if (!product.fiscal) D.fail(409,`Falta clasificación fiscal del producto ${product.id}`);
  D.product(product.fiscal);
  const key=`${product.proveedor_id}:${product.fiscal.tratamiento}`;
  const prior=groups.get(key) || 0;
  const rate=product.fiscal.tratamiento==='IVA16'?16:0;
  groups.set(key,prior+netCents);
  return Math.round((prior+netCents)*rate/100)-Math.round(prior*rate/100);
}
module.exports = { enabled,classify,decorate,lineTax };
