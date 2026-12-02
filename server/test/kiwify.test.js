// Venda pela Kiwify: cadastro só com compra aprovada; reembolso/chargeback bloqueia a empresa.
process.env.NODE_ENV = 'test';
process.env.OPEN_SIGNUP = 'false';
process.env.KIWIFY_WEBHOOK_TOKEN = 'token-de-teste-kiwify';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const { createApp } = await import('../src/app.js');
const { pool, withSystem } = await import('../src/db.js');

const TOKEN = process.env.KIWIFY_WEBHOOK_TOKEN;
const run = Date.now().toString(36);
const email = `comprador-${run}@teste.dev`;
const orderId = `ord-${run}`;
let server; let base;

before(() => { server = createApp().listen(0); base = `http://localhost:${server.address().port}`; });
after(async () => {
  await withSystem(async (db) => {
    await db.query(`DELETE FROM tenants WHERE slug LIKE $1`, [`%-${run}`]);
    await db.query(`DELETE FROM purchases WHERE order_id LIKE $1 OR email LIKE $2`, [`%${run}%`, `%${run}%`]);
    await db.query(`DELETE FROM purchase_events WHERE order_id LIKE $1`, [`%${run}%`]);
  });
  server.close(); await pool.end();
});

/** Envia um webhook como a Kiwify: corpo JSON bruto + ?signature=HMAC-SHA1(corpo, token). */
async function webhook(payload, { token = TOKEN, signature } = {}) {
  const body = JSON.stringify(payload);
  const sig = signature ?? crypto.createHmac('sha1', token).update(body).digest('hex');
  const r = await fetch(`${base}/api/webhooks/kiwify?signature=${sig}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  return { status: r.status, body: await r.json() };
}
const signup = (data) => fetch(`${base}/api/auth/signup`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
  body: JSON.stringify({ companyName: 'Loja Comprada', ownerName: 'Cliente Pagante', password: 'Senha1234', acceptTerms: true, ...data }),
}).then(async (r) => ({ status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie') }));

const paid = (o = orderId, e = email) => ({
  order_id: o, order_status: 'paid', webhook_event_type: 'order_approved',
  Customer: { full_name: 'Cliente Pagante', email: e }, Product: { product_name: 'Sistema de Agendamento' },
});

test('vetor oficial da documentação da Kiwify', async () => {
  const { verifyKiwifySignature } = await import('../src/services/kiwify.js');
  const body = '{"order_id":"9b1c2d3e-0000-4000-8000-000000000001","order_status":"paid","webhook_event_type":"order_approved"}';
  assert.ok(verifyKiwifySignature(Buffer.from(body), 'bf18f352a4f981b91dfa3f6d8742a81080ab8c86', 'kiwify-token-de-teste'));
});

test('cadastro bloqueado sem compra', async () => {
  const r = await signup({ slug: `semcompra-${run}`, email: `curioso-${run}@teste.dev` });
  assert.equal(r.status, 402);
  assert.match(r.body.error, /Compra não encontrada/);
  const p = await (await fetch(`${base}/api/platform`)).json();
  assert.equal(p.purchaseRequired, true);
});

test('webhook com assinatura inválida é recusado', async () => {
  assert.equal((await webhook(paid(), { signature: '0'.repeat(40) })).status, 401);
  assert.equal((await webhook(paid(), { token: 'outro-token' })).status, 401);
  const r = await fetch(`${base}/api/webhooks/kiwify`, { method: 'POST', body: JSON.stringify(paid()) });
  assert.equal(r.status, 401, 'sem assinatura');
});

test('compra aprovada libera exatamente um cadastro para o e-mail do comprador', async () => {
  const w = await webhook(paid());
  assert.equal(w.status, 200); assert.equal(w.body.status, 'paid');
  assert.equal((await webhook(paid())).status, 200, 'reenvio da Kiwify é idempotente');
  assert.equal((await signup({ slug: `outro-${run}`, email: `outro-${run}@teste.dev` })).status, 402, 'outro e-mail continua bloqueado');
  const ok = await signup({ slug: `loja-${run}`, email: email.toUpperCase() });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const again = await signup({ slug: `loja2-${run}`, email });
  assert.notEqual(again.status, 201, 'a mesma compra não cria segunda empresa');
});

test('reembolso bloqueia a empresa e encerra as sessões', async () => {
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email, password: 'Senha1234' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const w = await webhook({ ...paid(), order_status: 'refunded', webhook_event_type: 'order_refunded' });
  assert.equal(w.body.blocked, true);
  const me = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 401, 'sessão encerrada');
  const pub = await fetch(`${base}/api/public/loja-${run}`);
  assert.equal(pub.status, 423, 'página pública indisponível');
});

test('chargeback também bloqueia; eventos irrelevantes são apenas registrados', async () => {
  const o2 = `ord2-${run}`; const e2 = `segundo-${run}@teste.dev`;
  await webhook(paid(o2, e2));
  assert.equal((await signup({ slug: `seg-${run}`, email: e2 })).status, 201);
  const w = await webhook({ ...paid(o2, e2), order_status: 'chargedback', webhook_event_type: 'chargeback' });
  assert.equal(w.body.blocked, true);
  const pix = await webhook({ order_id: `ord3-${run}`, order_status: 'waiting_payment', webhook_event_type: 'pix_created' });
  assert.equal(pix.status, 200); assert.ok(pix.body.ignored);
  const events = await withSystem((db) => db.val('SELECT count(*) FROM purchase_events WHERE order_id LIKE $1', [`%${run}%`]));
  assert.ok(events >= 5);
});

test('pix gerado não libera cadastro antes do pagamento', async () => {
  const r = await signup({ slug: `pix-${run}`, email: `pix-${run}@teste.dev` });
  assert.equal(r.status, 402);
});
