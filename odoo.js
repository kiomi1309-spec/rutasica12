// Integración con Odoo vía JSON-RPC (crm.lead). Credenciales solo desde variables de entorno.
const { ODOO_URL, ODOO_DB, ODOO_USER, ODOO_API_KEY } = process.env;
export const odooConfigured = !!(ODOO_URL && ODOO_DB && ODOO_USER && ODOO_API_KEY);
async function rpc(service, method, args) {
  const r = await fetch(`${ODOO_URL}/jsonrpc`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: Date.now() }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.data?.message || 'Error de Odoo'); return j.result;
}
const call = (uid, model, m, a, kw = {}) => rpc('object', 'execute_kw', [ODOO_DB, uid, ODOO_API_KEY, model, m, a, kw]);
async function tagId(uid, name) {
  const f = await call(uid, 'crm.tag', 'search', [[['name', '=', name]]], { limit: 1 });
  return f[0] ?? call(uid, 'crm.tag', 'create', [{ name }]);
}
// Crea un lead con etiqueta Afiliación | Empleo | Sugerencia. Devuelve el id de Odoo o null en modo demostración.
export async function sendToOdoo(rec) {
  if (!odooConfigured) return { demo: true, id: null };
  const uid = await rpc('common', 'login', [ODOO_DB, ODOO_USER, ODOO_API_KEY]);
  if (!uid) throw new Error('Autenticación Odoo fallida');
  const tag = await tagId(uid, rec.tag);
  const id = await call(uid, 'crm.lead', 'create', [{
    name: `[${rec.tag}] ${rec.name}`, contact_name: rec.name, email_from: rec.email, phone: rec.phone,
    description: `Estado: Nuevo / Por revisar\nDistrito: ${rec.district}\nRecibido: ${rec.created}\n\n${JSON.stringify(rec.extra, null, 2)}`,
    tag_ids: [[6, 0, [tag]]] }]);
  return { demo: false, id };
}
