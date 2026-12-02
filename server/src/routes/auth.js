import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { withSystem, withTenant } from '../db.js';
import { ah, badRequest, conflict, HttpError, unauthorized } from '../lib/errors.js';
import { claimPurchase, purchaseRequired } from '../services/kiwify.js';
import { audit } from '../lib/audit.js';
import { sendMail } from '../lib/mailer.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../lib/security.js';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from '../lib/permissions.js';
import { DEFAULT_BRANDING, DEFAULT_SETTINGS, DEFAULT_TEMPLATES, resolveBranding, resolveSettings } from '../lib/tenantDefaults.js';
import { loadPlan } from '../lib/plans.js';
import * as v from '../lib/validators.js';
import { createSession, destroySession, requireUser } from '../middleware/auth.js';

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
  skip: () => config.env === 'test',
});

const r = Router();

/** Provisiona uma empresa completa (usado no cadastro e no painel master). */
export const FREE_PLAN = 'free';

/** Toda empresa recebe o acesso gratuito completo (sem período de avaliação). */
export async function provisionTenant(db, { companyName, slug, ownerName, email, password, phone }) {
  if (v.RESERVED_SLUGS.has(slug)) throw badRequest('Este endereço é reservado. Escolha outro.', { field: 'slug' });
  if (await db.one('SELECT 1 FROM tenants WHERE slug=$1', [slug])) throw conflict('Este endereço já está em uso.', { field: 'slug' });
  if (await db.one('SELECT 1 FROM users WHERE email=$1', [email])) throw conflict('Este e-mail já possui cadastro.', { field: 'email' });
  const plan = await db.one('SELECT * FROM plans WHERE code=$1', [FREE_PLAN]);
  if (!plan) throw new Error('Plano gratuito ausente — execute as migrações.');

  const tenant = await db.one(
    `INSERT INTO tenants (slug, name, email, phone, plan_id, branding, settings)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [slug, companyName, email, phone ?? null, plan.id, JSON.stringify(DEFAULT_BRANDING), JSON.stringify(DEFAULT_SETTINGS)],
  );
  await db.query(
    `INSERT INTO subscriptions (tenant_id, plan_id, status, price_cents) VALUES ($1,$2,'active',0)`,
    [tenant.id, plan.id],
  );
  const staff = await db.one(
    `INSERT INTO staff (tenant_id, name, email, phone) VALUES ($1,$2,$3,$4) RETURNING id`,
    [tenant.id, ownerName, email, phone ?? null],
  );
  const user = await db.one(
    `INSERT INTO users (tenant_id, name, email, password_hash, role, staff_id)
     VALUES ($1,$2,$3,$4,'owner',$5) RETURNING id, name, email`,
    [tenant.id, ownerName, email, await hashPassword(password), staff.id],
  );
  for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    await db.query('INSERT INTO role_permissions (tenant_id, role, permissions) VALUES ($1,$2,$3)', [tenant.id, role, perms]);
  }
  for (const [event, body] of Object.entries(DEFAULT_TEMPLATES)) {
    await db.query('INSERT INTO message_templates (tenant_id, event, body) VALUES ($1,$2,$3)', [tenant.id, event, body]);
  }
  return { tenant, user };
}

const signupSchema = z.object({
  companyName: v.name,
  slug: v.slug,
  ownerName: v.name,
  email: v.email,
  password: v.password,
  phone: v.phone.optional(),
  acceptTerms: z.literal(true, { message: 'É necessário aceitar os termos de uso.' }),
});

r.post('/signup', authLimiter, ah(async (req, res) => {
  const data = signupSchema.parse(req.body);
  const { tenant, user } = await withSystem(async (db) => {
    // Venda pela Kiwify: o cadastro só é liberado para o e-mail de uma compra aprovada e ainda não utilizada.
    let purchase = null;
    if (purchaseRequired()) {
      purchase = await claimPurchase(db, data.email);
      if (!purchase) {
        throw new HttpError(402, 'Compra não encontrada para este e-mail. Use o mesmo e-mail informado na compra. Se acabou de pagar, aguarde alguns minutos e tente novamente.', { field: 'email' });
      }
    }
    const out = await provisionTenant(db, data);
    if (purchase) await db.query('UPDATE purchases SET tenant_id=$2 WHERE id=$1', [purchase.id, out.tenant.id]);
    await audit(db, req, 'tenant.signup', 'tenant', out.tenant.id, { tenantId: out.tenant.id, orderId: purchase?.order_id });
    return out;
  });
  await createSession(req, res, { kind: 'user', subjectId: user.id, tenantId: tenant.id });
  res.status(201).json({ ok: true, slug: tenant.slug });
}));

r.get('/slug-available', ah(async (req, res) => {
  const parsed = v.slug.safeParse(req.query.slug);
  if (!parsed.success) return res.json({ available: false, reason: parsed.error.issues[0].message });
  if (v.RESERVED_SLUGS.has(parsed.data)) return res.json({ available: false, reason: 'Endereço reservado' });
  const taken = await withSystem((db) => db.one('SELECT 1 FROM tenants WHERE slug=$1', [parsed.data]));
  res.json({ available: !taken, reason: taken ? 'Endereço já em uso' : null });
}));

r.post('/login', authLimiter, ah(async (req, res) => {
  const { email, password } = z.object({ email: v.email, password: z.string().min(1).max(200) }).parse(req.body);
  const user = await withSystem((db) => db.one(
    `SELECT u.id, u.tenant_id, u.password_hash, u.active, t.status FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.email=$1`,
    [email],
  ));
  const ok = await verifyPassword(password, user?.password_hash);
  if (!user || !ok || !user.active) {
    if (user) await withSystem((db) => audit(db, { ip: req.ip }, 'auth.login_failed', 'user', user.id, { tenantId: user.tenant_id }));
    throw unauthorized('E-mail ou senha incorretos.');
  }
  if (user.status === 'blocked') throw badRequest('O acesso desta empresa está bloqueado. Entre em contato com o suporte.');
  if (user.status === 'deleted') throw unauthorized('E-mail ou senha incorretos.');
  await withSystem(async (db) => {
    await db.query('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
    await audit(db, { ip: req.ip, auth: { kind: 'user', subjectId: user.id, tenantId: user.tenant_id } }, 'auth.login', 'user', user.id);
  });
  await createSession(req, res, { kind: 'user', subjectId: user.id, tenantId: user.tenant_id });
  res.json({ ok: true });
}));

r.post('/logout', ah(async (req, res) => {
  await destroySession(req, res, 'user');
  res.json({ ok: true });
}));

r.get('/me', requireUser, ah(async (req, res) => {
  const a = req.auth;
  const data = await withTenant(a.tenantId, async (db) => {
    const t = await db.one('SELECT id, slug, name, email, phone, address, timezone, branding, settings, document, legal_name FROM tenants WHERE id=$1', [a.tenantId]);
    const plan = await loadPlan(db, a.tenantId);
    const sub = await db.one(`SELECT status, trial_ends_at, current_period_end FROM subscriptions WHERE status <> 'canceled' LIMIT 1`);
    return { t, plan, sub };
  });
  res.json({
    user: { id: a.subjectId, name: a.name, email: a.email, role: a.role, staffId: a.staffId, permissions: [...a.permissions] },
    tenant: { ...data.t, branding: resolveBranding(data.t.branding), settings: resolveSettings(data.t.settings) },
    plan: data.plan,
    subscription: data.sub,
    permissionCatalog: PERMISSIONS,
  });
}));

r.post('/change-password', requireUser, ah(async (req, res) => {
  const { current, next } = z.object({ current: z.string(), next: v.password }).parse(req.body);
  await withSystem(async (db) => {
    const u = await db.one('SELECT password_hash FROM users WHERE id=$1', [req.auth.subjectId]);
    if (!(await verifyPassword(current, u.password_hash))) throw badRequest('Senha atual incorreta.', { field: 'current' });
    await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.auth.subjectId, await hashPassword(next)]);
    // encerra outras sessões
    await db.query(`DELETE FROM sessions WHERE subject_id=$1 AND token_hash <> $2`, [req.auth.subjectId, sha256(req.cookies.af_session)]);
    await audit(db, req, 'auth.password_changed', 'user', req.auth.subjectId);
  });
  res.json({ ok: true });
}));

// Recuperação de senha (usuários de empresa e administradores master) ------------------
export async function startReset(kind, emailAddr) {
  const table = kind === 'master' ? 'platform_admins' : 'users';
  const subject = await withSystem((db) => db.one(`SELECT id, name, email FROM ${table} WHERE email=$1 AND active`, [emailAddr]));
  if (!subject) return; // resposta idêntica para não revelar contas existentes
  const token = randomToken();
  await withSystem((db) => db.query(
    `INSERT INTO password_resets (kind, subject_id, token_hash, expires_at) VALUES ($1,$2,$3, now() + interval '1 hour')`,
    [kind, subject.id, sha256(token)],
  ));
  const path = kind === 'master' ? '/master/redefinir-senha' : '/redefinir-senha';
  const link = `${config.appUrl}${path}?token=${token}`;
  await sendMail({
    to: subject.email,
    subject: `${config.platformName} — redefinição de senha`,
    text: `Olá ${subject.name},\n\nRecebemos um pedido para redefinir sua senha. Acesse o link abaixo (válido por 1 hora):\n${link}\n\nSe você não fez este pedido, ignore este e-mail.`,
  });
}

export async function finishReset(kind, token, newPassword) {
  const table = kind === 'master' ? 'platform_admins' : 'users';
  await withSystem(async (db) => {
    const pr = await db.one(
      `SELECT * FROM password_resets WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [sha256(token), kind],
    );
    if (!pr) throw badRequest('Link inválido ou expirado. Solicite uma nova redefinição.');
    await db.query(`UPDATE ${table} SET password_hash=$2 WHERE id=$1`, [pr.subject_id, await hashPassword(newPassword)]);
    await db.query('UPDATE password_resets SET used_at=now() WHERE id=$1', [pr.id]);
    await db.query('DELETE FROM sessions WHERE subject_id=$1', [pr.subject_id]);
    const tenantId = kind === 'user' ? await db.val('SELECT tenant_id FROM users WHERE id=$1', [pr.subject_id]) : null;
    await audit(db, { auth: { kind, subjectId: pr.subject_id, tenantId } }, 'auth.password_reset', kind, pr.subject_id);
  });
}

r.post('/forgot', authLimiter, ah(async (req, res) => {
  const { email } = z.object({ email: v.email }).parse(req.body);
  await startReset('user', email);
  res.json({ ok: true, message: 'Se o e-mail estiver cadastrado, você receberá um link de redefinição.' });
}));

r.post('/reset', authLimiter, ah(async (req, res) => {
  const { token, password } = z.object({ token: z.string().min(10), password: v.password }).parse(req.body);
  await finishReset('user', token, password);
  res.json({ ok: true });
}));

export default r;
