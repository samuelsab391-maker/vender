// Painel master do proprietário da plataforma (separado dos administradores das empresas).
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { withSystem } from '../db.js';
import { ah, badRequest, notFound, unauthorized } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { emailConfigured } from '../lib/mailer.js';
import { FEATURE_LABELS, LIMIT_LABELS } from '../lib/plans.js';
import { verifyPassword } from '../lib/security.js';
import * as v from '../lib/validators.js';
import { createSession, destroySession, requireMaster } from '../middleware/auth.js';
import { gatewayEnabled } from '../services/billing.js';
import { authLimiter, finishReset, provisionTenant, startReset } from './auth.js';

const r = Router();
const sys = withSystem;

r.post('/login', authLimiter, ah(async (req, res) => {
  const { email, password } = z.object({ email: v.email, password: z.string().min(1).max(200) }).parse(req.body);
  const a = await sys((db) => db.one('SELECT id, password_hash, active FROM platform_admins WHERE email=$1', [email]));
  if (!a || !a.active || !(await verifyPassword(password, a.password_hash))) throw unauthorized('E-mail ou senha incorretos.');
  await sys(async (db) => {
    await db.query('UPDATE platform_admins SET last_login_at=now() WHERE id=$1', [a.id]);
    await audit(db, { ip: req.ip, auth: { kind: 'master', subjectId: a.id } }, 'master.login', 'platform_admin', a.id);
  });
  await createSession(req, res, { kind: 'master', subjectId: a.id });
  res.json({ ok: true });
}));

r.post('/logout', ah(async (req, res) => { await destroySession(req, res, 'master'); res.json({ ok: true }); }));

r.post('/forgot', authLimiter, ah(async (req, res) => {
  const { email } = z.object({ email: v.email }).parse(req.body);
  await startReset('master', email);
  res.json({ ok: true, message: 'Se o e-mail estiver cadastrado, você receberá um link de redefinição.' });
}));
r.post('/reset', authLimiter, ah(async (req, res) => {
  const { token, password } = z.object({ token: z.string().min(10), password: v.password }).parse(req.body);
  await finishReset('master', token, password);
  res.json({ ok: true });
}));

r.use(requireMaster);

r.get('/me', (req, res) => res.json({
  admin: { id: req.auth.subjectId, name: req.auth.name, email: req.auth.email },
  integrations: { email: emailConfigured(), gateway: gatewayEnabled(), kiwify: Boolean(config.kiwifyToken), openSignup: config.openSignup },
  featureLabels: FEATURE_LABELS, limitLabels: LIMIT_LABELS,
}));

r.get('/stats', ah(async (_req, res) => {
  const out = await sys(async (db) => {
    const totals = await db.one(`SELECT
      (SELECT count(*) FROM tenants WHERE status <> 'deleted')::int AS tenants,
      (SELECT count(*) FROM tenants WHERE status = 'active')::int AS active_tenants,
      (SELECT count(*) FROM tenants WHERE status = 'blocked')::int AS blocked_tenants,
      (SELECT count(*) FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE t.status <> 'deleted')::int AS users,
      (SELECT count(*) FROM appointments)::int AS appointments,
      (SELECT count(*) FROM appointments WHERE created_at >= date_trunc('month', now()))::int AS appointments_month,
      (SELECT count(*) FROM clients)::int AS clients,
      (SELECT COALESCE(sum(s.price_cents),0) FROM subscriptions s JOIN tenants t ON t.id=s.tenant_id
         WHERE s.status='active' AND t.status='active')::int AS mrr,
      (SELECT count(*) FROM subscriptions WHERE status='trialing')::int AS trialing,
      (SELECT count(*) FROM subscriptions WHERE status='past_due')::int AS past_due,
      (SELECT COALESCE(sum(amount_cents),0) FROM subscription_payments WHERE status='paid' AND paid_at >= date_trunc('month', now()))::int AS revenue_month`);
    const signups = await db.many(`
      WITH m AS (SELECT generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') AS m)
      SELECT to_char(m.m,'YYYY-MM') AS month,
        (SELECT count(*) FROM tenants t WHERE date_trunc('month', t.created_at) = m.m)::int AS tenants,
        (SELECT count(*) FROM appointments a WHERE date_trunc('month', a.created_at) = m.m)::int AS appointments
      FROM m ORDER BY m.m`);
    const byPlan = await db.many(`SELECT p.name, count(t.id)::int AS total FROM plans p LEFT JOIN tenants t ON t.plan_id=p.id AND t.status <> 'deleted' GROUP BY p.name, p.sort ORDER BY p.sort`);
    return { totals, signups, byPlan };
  });
  res.json(out);
}));

// Empresas --------------------------------------------------------------------------------
r.get('/tenants', ah(async (req, res) => {
  const q = z.object({ search: z.string().max(100).optional(), status: z.enum(['active', 'blocked', 'deleted']).optional() }).parse(req.query);
  const rows = await sys((db) => db.many(`
    SELECT t.id, t.slug, t.name, t.email, t.phone, t.status, t.created_at, t.deleted_at, p.name AS plan_name, p.code AS plan_code,
      (SELECT count(*) FROM users u WHERE u.tenant_id=t.id)::int AS users,
      (SELECT count(*) FROM appointments a WHERE a.tenant_id=t.id)::int AS appointments,
      (SELECT count(*) FROM appointments a WHERE a.tenant_id=t.id AND a.created_at >= date_trunc('month', now()))::int AS appointments_month,
      (SELECT count(*) FROM clients c WHERE c.tenant_id=t.id)::int AS clients,
      (SELECT s.status FROM subscriptions s WHERE s.tenant_id=t.id AND s.status <> 'canceled' LIMIT 1) AS subscription_status
    FROM tenants t LEFT JOIN plans p ON p.id=t.plan_id
    WHERE ($1::text IS NULL OR t.name ILIKE '%'||$1||'%' OR t.slug::text ILIKE '%'||$1||'%' OR t.email::text ILIKE '%'||$1||'%')
      AND (($2::text IS NULL AND t.status <> 'deleted') OR t.status = $2)
    ORDER BY t.created_at DESC LIMIT 500`, [q.search || null, q.status ?? null]));
  res.json(rows);
}));

r.get('/tenants/:id', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const out = await sys(async (db) => {
    const t = await db.one('SELECT t.*, p.name AS plan_name FROM tenants t LEFT JOIN plans p ON p.id=t.plan_id WHERE t.id=$1', [id]);
    if (!t) throw notFound('Empresa não encontrada.');
    const users = await db.many('SELECT id, name, email, role, active, last_login_at FROM users WHERE tenant_id=$1 ORDER BY role, name', [id]);
    const subscriptions = await db.many('SELECT s.*, p.name AS plan_name FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=$1 ORDER BY s.created_at DESC', [id]);
    const payments = await db.many('SELECT * FROM subscription_payments WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 50', [id]);
    const usage = await db.one(`SELECT
      (SELECT count(*) FROM staff WHERE tenant_id=$1 AND active)::int AS staff,
      (SELECT count(*) FROM services WHERE tenant_id=$1)::int AS services,
      (SELECT count(*) FROM clients WHERE tenant_id=$1)::int AS clients,
      (SELECT count(*) FROM appointments WHERE tenant_id=$1)::int AS appointments`, [id]);
    const activity = await db.many('SELECT action, actor_name, actor_type, created_at FROM audit_logs WHERE tenant_id=$1 ORDER BY id DESC LIMIT 30', [id]);
    return { ...t, users, subscriptions, payments, usage, activity };
  });
  res.json(out);
}));

r.post('/tenants', ah(async (req, res) => {
  const d = z.object({
    companyName: v.name, slug: v.slug, ownerName: v.name, email: v.email, password: v.password,
    phone: v.phone.optional(),
  }).parse(req.body);
  const out = await sys(async (db) => {
    const { tenant } = await provisionTenant(db, d);
    await audit(db, req, 'master.tenant_create', 'tenant', tenant.id, { tenantId: tenant.id });
    return tenant;
  });
  res.status(201).json({ id: out.id, slug: out.slug });
}));

r.put('/tenants/:id', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = z.object({
    name: v.name, slug: v.slug, email: v.email.nullable().optional(), phone: z.string().max(20).nullable().optional(),
  }).parse(req.body);
  await sys(async (db) => {
    const t = await db.one('UPDATE tenants SET name=$2, slug=$3, email=$4, phone=$5 WHERE id=$1 RETURNING id',
      [id, d.name, d.slug, d.email ?? null, d.phone ?? null]);
    if (!t) throw notFound();
    await audit(db, req, 'master.tenant_update', 'tenant', id, { tenantId: id });
  });
  res.json({ ok: true });
}));

r.post('/tenants/:id/block', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Informe o motivo').max(300) }).parse(req.body);
  await sys(async (db) => {
    const t = await db.one(`UPDATE tenants SET status='blocked', blocked_reason=$2 WHERE id=$1 AND status='active' RETURNING id`, [id, reason]);
    if (!t) throw badRequest('Empresa não está ativa.');
    await db.query('DELETE FROM sessions WHERE tenant_id=$1', [id]);
    await audit(db, req, 'master.tenant_block', 'tenant', id, { tenantId: id, reason });
  });
  res.json({ ok: true });
}));

r.post('/tenants/:id/unblock', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  await sys(async (db) => {
    const t = await db.one(`UPDATE tenants SET status='active', blocked_reason=NULL WHERE id=$1 AND status='blocked' RETURNING id`, [id]);
    if (!t) throw badRequest('Empresa não está bloqueada.');
    await audit(db, req, 'master.tenant_unblock', 'tenant', id, { tenantId: id });
  });
  res.json({ ok: true });
}));

/**
 * Exclusão segura em duas etapas:
 * 1) "delete": exige senha do master + digitação do endereço; desativa e revoga acessos (reversível por 30 dias).
 * 2) "purge": remoção definitiva de todos os dados, apenas para empresas já excluídas.
 */
const confirmSchema = z.object({ password: z.string().min(1), confirmSlug: z.string() });
async function confirmMaster(db, req, tenantId, d) {
  const a = await db.one('SELECT password_hash FROM platform_admins WHERE id=$1', [req.auth.subjectId]);
  if (!(await verifyPassword(d.password, a.password_hash))) throw badRequest('Senha incorreta.', { field: 'password' });
  const t = await db.one('SELECT slug, status, deleted_at FROM tenants WHERE id=$1', [tenantId]);
  if (!t) throw notFound();
  if (t.slug !== d.confirmSlug.trim().toLowerCase()) throw badRequest('O endereço digitado não confere.', { field: 'confirmSlug' });
  return t;
}

r.post('/tenants/:id/delete', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = confirmSchema.parse(req.body);
  await sys(async (db) => {
    const t = await confirmMaster(db, req, id, d);
    if (t.status === 'deleted') throw badRequest('Empresa já excluída.');
    await db.query(`UPDATE tenants SET status='deleted', deleted_at=now() WHERE id=$1`, [id]);
    await db.query(`UPDATE subscriptions SET status='canceled', canceled_at=now() WHERE tenant_id=$1 AND status <> 'canceled'`, [id]);
    await db.query('DELETE FROM sessions WHERE tenant_id=$1', [id]);
    await audit(db, req, 'master.tenant_delete', 'tenant', id, { tenantId: id });
  });
  res.json({ ok: true });
}));

r.post('/tenants/:id/restore', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  await sys(async (db) => {
    const t = await db.one(`UPDATE tenants SET status='active', deleted_at=NULL WHERE id=$1 AND status='deleted' RETURNING plan_id`, [id]);
    if (!t) throw badRequest('Empresa não está excluída.');
    const plan = await db.one('SELECT price_cents FROM plans WHERE id=$1', [t.plan_id]);
    await db.query(`INSERT INTO subscriptions (tenant_id, plan_id, status, price_cents) VALUES ($1,$2,'active',$3)`, [id, t.plan_id, plan?.price_cents ?? 0]);
    await audit(db, req, 'master.tenant_restore', 'tenant', id, { tenantId: id });
  });
  res.json({ ok: true });
}));

r.post('/tenants/:id/purge', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = confirmSchema.parse(req.body);
  await sys(async (db) => {
    const t = await confirmMaster(db, req, id, d);
    if (t.status !== 'deleted') throw badRequest('Exclua a empresa antes de removê-la definitivamente.');
    await db.query('DELETE FROM tenants WHERE id=$1', [id]);    // cascata em todas as tabelas
    await audit(db, req, 'master.tenant_purge', 'tenant', id, { slug: t.slug });
  });
  res.json({ ok: true });
}));

// Planos ------------------------------------------------------------------------------------
r.get('/plans', ah(async (_req, res) => {
  res.json(await sys((db) => db.many(`SELECT p.*, (SELECT count(*) FROM tenants t WHERE t.plan_id=p.id AND t.status<>'deleted')::int AS tenants FROM plans p ORDER BY sort`)));
}));

const planSchema = z.object({
  code: z.string().regex(/^[a-z0-9_-]{2,30}$/, 'Código inválido'),
  name: v.name,
  description: z.string().max(500).default(''),
  price_cents: v.cents,
  interval: z.enum(['month', 'year']),
  trial_days: z.number().int().min(0).max(90),
  active: z.boolean(),
  public: z.boolean(),
  sort: z.number().int(),
  features: z.object(Object.fromEntries(Object.keys(FEATURE_LABELS).map((k) => [k, z.boolean()]))),
  limits: z.object(Object.fromEntries(Object.keys(LIMIT_LABELS).map((k) => [k, z.number().int().min(0).max(10_000_000)]))),
});

r.post('/plans', ah(async (req, res) => {
  const d = planSchema.parse(req.body);
  const row = await sys(async (db) => {
    const p = await db.one(
      `INSERT INTO plans (code, name, description, price_cents, interval, trial_days, active, public, sort, features, limits)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [d.code, d.name, d.description, d.price_cents, d.interval, d.trial_days, d.active, d.public, d.sort, d.features, d.limits]);
    await audit(db, req, 'master.plan_create', 'plan', p.id, d);
    return p;
  });
  res.status(201).json(row);
}));

r.put('/plans/:id', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = planSchema.parse(req.body);
  const row = await sys(async (db) => {
    const p = await db.one(
      `UPDATE plans SET code=$2, name=$3, description=$4, price_cents=$5, interval=$6, trial_days=$7, active=$8, public=$9, sort=$10,
              features=$11, limits=$12 WHERE id=$1 RETURNING *`,
      [id, d.code, d.name, d.description, d.price_cents, d.interval, d.trial_days, d.active, d.public, d.sort, d.features, d.limits]);
    if (!p) throw notFound();
    await audit(db, req, 'master.plan_update', 'plan', id, d);
    return p;
  });
  res.json(row);
}));

// Assinaturas e pagamentos -----------------------------------------------------------------
r.get('/subscriptions', ah(async (_req, res) => {
  res.json(await sys((db) => db.many(`
    SELECT s.*, t.name AS tenant_name, t.slug, p.name AS plan_name FROM subscriptions s
      JOIN tenants t ON t.id=s.tenant_id JOIN plans p ON p.id=s.plan_id
     WHERE s.status <> 'canceled' ORDER BY s.created_at DESC LIMIT 1000`)));
}));

r.put('/subscriptions/:id', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = z.object({
    status: z.enum(['trialing', 'active', 'past_due', 'canceled']),
    price_cents: v.cents,
    current_period_end: v.date.nullable().optional(),
  }).parse(req.body);
  await sys(async (db) => {
    const s = await db.one(
      `UPDATE subscriptions SET status=$2, price_cents=$3, current_period_end=$4, canceled_at = CASE WHEN $2='canceled' THEN now() ELSE NULL END
        WHERE id=$1 RETURNING tenant_id`, [id, d.status, d.price_cents, d.current_period_end ?? null]);
    if (!s) throw notFound();
    await audit(db, req, 'master.subscription_update', 'subscription', id, { tenantId: s.tenant_id, ...d });
  });
  res.json({ ok: true });
}));

r.get('/payments', ah(async (_req, res) => {
  res.json(await sys((db) => db.many(`
    SELECT sp.*, t.name AS tenant_name, t.slug FROM subscription_payments sp JOIN tenants t ON t.id=sp.tenant_id
     ORDER BY sp.created_at DESC LIMIT 500`)));
}));

r.post('/payments', ah(async (req, res) => {
  const d = z.object({
    tenant_id: v.uuid, amount_cents: v.cents, status: z.enum(['paid', 'pending', 'failed', 'refunded']),
    method: z.string().trim().min(2).max(40), reference: v.optText(120),
    period_start: v.date.nullable().optional(), period_end: v.date.nullable().optional(),
  }).parse(req.body);
  const row = await sys(async (db) => {
    const sub = await db.one(`SELECT id FROM subscriptions WHERE tenant_id=$1 AND status <> 'canceled'`, [d.tenant_id]);
    const p = await db.one(
      `INSERT INTO subscription_payments (tenant_id, subscription_id, amount_cents, status, method, reference, paid_at, period_start, period_end)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [d.tenant_id, sub?.id ?? null, d.amount_cents, d.status, d.method, d.reference, d.status === 'paid' ? new Date() : null,
        d.period_start ?? null, d.period_end ?? null]);
    if (sub && d.status === 'paid' && d.period_end) {
      await db.query(`UPDATE subscriptions SET status='active', current_period_end=$2 WHERE id=$1`, [sub.id, d.period_end]);
    }
    await audit(db, req, 'master.payment_create', 'subscription_payment', p.id, { tenantId: d.tenant_id, amount: d.amount_cents });
    return p;
  });
  res.status(201).json(row);
}));

// Vendas (Kiwify) ------------------------------------------------------------------------
r.get('/purchases', ah(async (req, res) => {
  const q = z.object({ search: z.string().max(100).optional() }).parse(req.query);
  res.json(await sys((db) => db.many(`
    SELECT p.id, p.provider, p.order_id, p.status, p.email, p.customer_name, p.product_name, p.created_at, p.updated_at,
           t.id AS tenant_id, t.name AS tenant_name, t.slug AS tenant_slug
      FROM purchases p LEFT JOIN tenants t ON t.id = p.tenant_id
     WHERE ($1::text IS NULL OR p.email::text ILIKE '%'||$1||'%' OR p.order_id ILIKE '%'||$1||'%' OR p.customer_name ILIKE '%'||$1||'%')
     ORDER BY p.created_at DESC LIMIT 500`, [q.search || null])));
}));

/** Liberação manual (ex.: cliente usou outro e-mail na compra, venda fora da Kiwify). */
r.post('/purchases', ah(async (req, res) => {
  const d = z.object({ email: v.email, customer_name: v.optText(120), note: v.optText(200) }).parse(req.body);
  const row = await sys(async (db) => {
    const p = await db.one(
      `INSERT INTO purchases (provider, order_id, status, email, customer_name, raw) VALUES ('manual', $1, 'paid', $2, $3, $4) RETURNING *`,
      [`manual-${Date.now()}`, d.email, d.customer_name, { note: d.note, by: req.auth.email }]);
    await audit(db, req, 'master.purchase_manual', 'purchase', p.id, { email: d.email });
    return p;
  });
  res.status(201).json(row);
}));

r.get('/audit', ah(async (_req, res) => {
  res.json(await sys((db) => db.many(`
    SELECT l.*, t.name AS tenant_name FROM audit_logs l LEFT JOIN tenants t ON t.id=l.tenant_id ORDER BY l.id DESC LIMIT 300`)));
}));

export default r;
