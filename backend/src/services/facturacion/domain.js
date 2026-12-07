const catalog = require('./catalogos-sat.json');
const postalCodes = new Set(catalog.postal_codes);
const MICRO = 1000000n;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(status, message, code = 'FISCAL_VALIDATION') {
  throw Object.assign(new Error(message), { status, code });
}
function text(value, field, max = 254) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[<>\x00-\x1f]/.test(value)) {
    fail(400, `${field}: dato obligatorio o formato inválido`);
  }
  return value.trim();
}
function id(value) {
  if (!/^[1-9]\d{0,9}$/.test(String(value)) || Number(value) > 2147483647) fail(400, 'Identificador inválido');
  return Number(value);
}
function decimal(value, precision = 6) {
  const raw = String(value);
  if (!new RegExp(`^\\d{1,10}(?:\\.\\d{1,${precision}})?$`).test(raw)) fail(400, 'Importe o cantidad inválida');
  const [whole, fraction = ''] = raw.split('.');
  return BigInt(whole) * MICRO + BigInt(fraction.padEnd(6, '0'));
}
const roundDiv = (a, b) => (a + b / 2n) / b;
function fixed(value, digits = 2) {
  const unit = 10n ** BigInt(6 - digits);
  const n = roundDiv(value, unit), scale = 10n ** BigInt(digits);
  return `${n / scale}.${String(n % scale).padStart(digits, '0')}`;
}
const apiNumber = value => Number(fixed(value, 6));
function rfc(value) {
  const normalized = text(value, 'RFC', 13).toUpperCase();
  if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(normalized)) fail(400, 'RFC con formato inválido');
  if (['XAXX010101000', 'XEXX010101000'].includes(normalized)) fail(422, 'Este flujo requiere RFC nominativo; globales y extranjeros necesitan un proceso fiscal específico');
  const birth = normalized.slice(-9, -3), month = +birth.slice(2, 4), day = +birth.slice(4);
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2000 + +birth.slice(0, 2), month, 0)).getUTCDate()) fail(400, 'Fecha del RFC inválida');
  return normalized;
}
function profile(input, { issuer = false } = {}) {
  const result = { rfc: rfc(input.rfc), nombre: text(input.nombre, 'Razón social'),
    regimen: text(input.regimen, 'Régimen', 3), cp: text(input.cp, 'Código postal', 5) };
  const person = result.rfc.length === 13 ? 'physical' : 'legal';
  if (!catalog.regimes[result.regimen]?.[person]) fail(400, 'Régimen fiscal incompatible con el tipo de persona');
  if (!/^\d{5}$/.test(result.cp) || !postalCodes.has(result.cp)) fail(400, 'Código postal ausente del catálogo SAT');
  if (!issuer) {
    result.uso = text(input.uso, 'Uso de CFDI', 3);
    const use = catalog.uses[result.uso];
    if (!use?.[person] || !use.regimes.includes(result.regimen) || ['CP01', 'CN01'].includes(result.uso)) {
      fail(400, 'Uso de CFDI incompatible con el régimen o con una factura de ingreso');
    }
    result.email = input.email ? text(input.email, 'Correo', 254) : '';
    if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) fail(400, 'Correo inválido');
  }
  return result;
}
function product(input) {
  const key = text(input.clave_producto, 'Clave producto', 8), unit = text(input.clave_unidad, 'Clave unidad', 5);
  if (!catalog.products[key] || key === '01010101') fail(400, 'Selecciona una clave específica del catálogo SAT');
  if (catalog.products[key][1]) fail(422, 'La clave seleccionada requiere revisión de un complemento específico');
  if (!catalog.units[unit]) fail(400, 'Clave de unidad no incluida en el catálogo SAT');
  if (!['IVA16', 'IVA0', 'EXENTO', 'NO_OBJETO'].includes(input.tratamiento)) fail(400, 'Tratamiento fiscal inválido');
  return { clave_producto: key, clave_unidad: unit, tratamiento: input.tratamiento };
}
function taxesFor(treatment) {
  if (treatment === 'NO_OBJETO') return [];
  if (treatment === 'EXENTO') return [{ type: 'IVA', factor: 'Exento', rate: 0 }];
  if (['IVA16', 'IVA0'].includes(treatment)) return [{ type: 'IVA', factor: 'Tasa', rate: treatment === 'IVA16' ? 0.16 : 0 }];
  fail(422, 'Falta clasificación fiscal del concepto');
}
function calculate(items) {
  if (!Array.isArray(items) || !items.length || items.length > 200) fail(400, 'Se requieren entre 1 y 200 conceptos');
  let subtotal = 0n, discount = 0n;
  const groups = new Map();
  const lines = items.map(item => {
    const quantity = decimal(item.quantity), price = decimal(item.product.price);
    if (!quantity) fail(400, 'Cantidad debe ser positiva');
    const amount = roundDiv(quantity * price, MICRO), reduction = decimal(item.discount ?? 0);
    if (reduction > amount) fail(400, 'Descuento superior al importe');
    subtotal += amount; discount += reduction;
    const base = amount - reduction;
    const taxes = item.product.taxes;
    if (!Array.isArray(taxes)) fail(400, 'Los impuestos deben declararse explícitamente');
    const seen = new Set();
    for (const tax of taxes) {
      if (!['IVA','ISR'].includes(tax.type) || !['Tasa','Exento'].includes(tax.factor) ||
          (tax.factor === 'Exento' && (tax.type !== 'IVA' || tax.withholding))) fail(422, 'Tratamiento de impuesto no soportado');
      const rate = decimal(tax.rate);
      if (tax.factor === 'Exento' && rate !== 0n) fail(400, 'Exento no lleva tasa');
      if (!tax.withholding && (tax.type !== 'IVA' || ![0n,160000n].includes(rate))) fail(422, 'Tasa de traslado no soportada');
      if (tax.withholding && (rate > (tax.type === 'IVA' ? 160000n : MICRO) || tax.factor !== 'Tasa')) fail(400, 'Retención fuera del rango admitido');
      const key = [tax.type, tax.factor, String(rate), Boolean(tax.withholding)].join(':');
      if (seen.has(key)) fail(400, 'Impuesto duplicado');
      seen.add(key);
      const group = groups.get(key) || { ...tax, base: 0n, amount: 0n };
      group.base += base;
      group.amount += tax.factor === 'Exento' ? 0n : roundDiv(base * rate, MICRO);
      groups.set(key, group);
    }
    if (item.product.taxability === '01' && taxes.length) fail(400, 'No objeto no permite impuestos');
    if (item.product.taxability === '02' && !taxes.length) fail(400, 'Falta desglose de impuestos');
    return { ...item, amount: fixed(amount, 6), base: fixed(base, 6) };
  });
  let total = decimal(fixed(subtotal)) - decimal(fixed(discount));
  const taxGroups = [...groups.values()].map(tax => {
    const amount = decimal(fixed(tax.amount));
    total += tax.withholding ? -amount : amount;
    return { ...tax, base: fixed(tax.base, 6), amount: fixed(tax.amount) };
  });
  if (total <= 0n || total > 9999999999990000n) fail(400, 'Total fuera de rango');
  return { items: lines, subtotal: fixed(subtotal), discount: fixed(discount), taxes: taxGroups, total: fixed(total) };
}
function customer(p) {
  return { legal_name: p.nombre, tax_id: p.rfc, tax_system: p.regimen, address: { zip: p.cp }, ...(p.email ? { email: p.email } : {}) };
}
function paymentForm(value, method) {
  if (!catalog.payment_forms[value]) fail(400, 'Forma de pago inválida');
  if (value==='30') fail(422, 'La aplicación fiscal de anticipos necesita un proceso específico que no está habilitado');
  if (method === 'PPD' && value !== '99') fail(400, 'PPD requiere forma de pago 99');
  if (method === 'PUE' && value === '99') fail(400, 'PUE requiere la forma de pago efectivamente identificada');
  return value;
}
function catalogSummary() {
  return { version: catalog.version, as_of: catalog.as_of, source: catalog.source,
    regimes: catalog.regimes, uses: catalog.uses, payment_forms: catalog.payment_forms };
}
module.exports = { fail, text, id, rfc, profile, product, calculate, decimal, fixed, apiNumber,
  roundDiv, customer, taxesFor, paymentForm, catalogSummary, catalog, UUID, MICRO };
