const { fail, catalog } = require('./domain');
const BASE = 'https://www.facturapi.io/v2';
class ProviderError extends Error {
  constructor(code, uncertain = false, status = 502) {
    super('No se pudo confirmar la operación fiscal; consulta el historial y concilia antes de emitir de nuevo');
    Object.assign(this, { code, uncertain, status });
  }
}
function settings(issuer, mutation = false) {
  if (!['test','live'].includes(issuer.entorno) || !/^BILLING_KEY_[A-Z0-9_]{1,60}$/.test(issuer.secreto_ref)) fail(503, 'Referencia de configuración fiscal inválida');
  const secret = process.env[issuer.secreto_ref];
  if (!secret || !secret.startsWith(issuer.entorno === 'test' ? 'sk_test_' : 'sk_live_')) fail(503, 'Falta la clave del ambiente y emisor fiscal correspondiente', 'BILLING_NOT_CONFIGURED');
  if (issuer.entorno === 'live' && mutation) {
    if (process.env.BILLING_PRODUCTION_AUTHORIZED !== 'true' || process.env.BILLING_FISCAL_REVIEW_APPROVED !== 'true') fail(403, 'Producción requiere autorización y revisión fiscal explícitas');
    if (process.env.BILLING_TAX_PRICING_ENABLED !== 'true') fail(403, 'Producción requiere precios e impuestos clasificados por producto');
    const age = (Date.now() - Date.parse(catalog.as_of)) / 86400000;
    if (age > 31 || age < -1) fail(503, 'Revisa y actualiza los catálogos antes de emitir en producción');
  }
  return secret;
}
async function readLimited(response, max = 5 * 1024 * 1024) {
  if (Number(response.headers.get('content-length')) > max) throw new ProviderError('PAC_RESPONSE_TOO_LARGE', true);
  const parts = []; let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > max) throw new ProviderError('PAC_RESPONSE_TOO_LARGE', true);
    parts.push(Buffer.from(part));
  }
  return Buffer.concat(parts);
}
class Facturapi {
  constructor(issuer, fetcher = globalThis.fetch) { this.issuer = issuer; this.fetch = fetcher; }
  async request(path, { method = 'GET', body, binary = false } = {}) {
    const secret = settings(this.issuer, method !== 'GET');
    try {
      const response = await this.fetch(BASE + path, { method, redirect: 'error',
        signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${secret}`,
          'Accept-Language': 'es', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!response.ok) {
        // Never expose provider messages: they may contain RFCs or submitted values.
        const uncertain = response.status >= 500 || [408,409,429].includes(response.status);
        throw new ProviderError(`PAC_HTTP_${response.status}`, uncertain, [401,403].includes(response.status) ? 503 : 502);
      }
      const bytes = await readLimited(response);
      if (binary) return bytes;
      try { return JSON.parse(bytes.toString('utf8')); }
      catch { throw new ProviderError('PAC_INVALID_JSON', true); }
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError('PAC_NETWORK_UNCERTAIN', method !== 'GET');
    }
  }
  organization() { return this.request('/organizations/me'); }
  create(payload) { return this.request('/invoices', { method: 'POST', body: payload }); }
  get(id) { return this.request('/invoices/' + encodeURIComponent(id)); }
  async find(externalId) {
    const result = await this.request('/invoices?external_id=' + encodeURIComponent(externalId) + '&limit=100');
    if (!Array.isArray(result.data) || result.data.length > 1 || result.total_pages > 1) throw new ProviderError('PAC_RECONCILIATION_AMBIGUOUS', true);
    return result.data[0] || null;
  }
  download(id, format) { return this.request(`/invoices/${encodeURIComponent(id)}/${format}`, { binary: true }); }
  cancel(id, motive, replacement) {
    const query = new URLSearchParams({ motive, ...(replacement ? { substitution: replacement } : {}) });
    return this.request(`/invoices/${encodeURIComponent(id)}?${query}`, { method: 'DELETE' });
  }
  email(id, email) { return this.request(`/invoices/${encodeURIComponent(id)}/email`, { method: 'POST', body: { email } }); }
}
function validateOrganization(remote, issuer) {
  if (remote?.id !== issuer.organizacion || remote.legal?.tax_id !== issuer.rfc ||
      remote.legal?.legal_name !== issuer.nombre || remote.legal?.tax_system !== issuer.regimen || remote.legal?.address?.zip !== issuer.cp) {
    fail(409, 'La organización del PAC no coincide con el emisor configurado', 'PAC_ISSUER_MISMATCH');
  }
  if (issuer.entorno === 'live' && (remote.is_production_ready !== true || remote.certificate?.has_certificate !== true ||
      !Number.isFinite(Date.parse(remote.certificate?.expires_at)) || Date.parse(remote.certificate.expires_at) <= Date.now())) {
    fail(409, 'El CSD o los requisitos de la organización no permiten emitir', 'PAC_CERTIFICATE_NOT_READY');
  }
}
module.exports = { Facturapi, ProviderError, validateOrganization, settings };
