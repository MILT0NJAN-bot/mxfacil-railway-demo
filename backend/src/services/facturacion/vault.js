const crypto = require('node:crypto');
const { fail } = require('./domain');
function key() {
  const value = process.env.BILLING_ENCRYPTION_KEY;
  if (!/^[a-f0-9]{64}$/i.test(value || '')) fail(503, 'Facturación requiere configurar su clave de cifrado', 'BILLING_NOT_CONFIGURED');
  return Buffer.from(value, 'hex');
}
function seal(value, context) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}
function open(value, context) {
  const [version, iv, tag, data] = value.split('.');
  if (version !== 'v1') throw new Error('BILLING_CIPHER_VERSION');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAAD(Buffer.from(context)); decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
}
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
module.exports = { seal, open, hash };
