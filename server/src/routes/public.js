// Página pública de agendamento de cada empresa (sem login obrigatório).
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { config } from '../config.js';
import { withSystem, withTenant } from '../db.js';
import { ah, badRequest, conflict, HttpError, notFound, unauthorized } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { loadPlan } from '../lib/plans.js';
import { hashPassword, sha256, verifyPassword } from '../lib/security.js';
import { resolveBranding } from '../lib/tenantDefaults.js';
import * as v from '../lib/validators.js';
import { createSession, destroySession, loadClient } from '../middleware/auth.js';
import { computeSlots, loadTenantCtx } from '../services/availability.js';
import { ACTIVE, changeStatus, createAppointment } from '../services/appointments.js';
import { notifyLater } from '../services/notifications.js';

const r = Router({ mergeParams: true });
const bookLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Muitas tentativas. Aguarde alguns minutos.' }, skip: () => config.env === 'test',
});

/** Resolve a empresa pelo endereço público. Empresas bloqueadas/excluídas não ficam acessíveis. */
async function tenantBySlug(slug) {
  const t = await withSystem((db) => db.one('SELECT id, status FROM tenants WHERE slug=$1', [slug]));
  if (!t || t.status === 'deleted') throw notFound('Empresa não encontrada.');
  if (t.status === 'blocked') throw new HttpError(423, 'A página de agendamentos desta empresa está temporariamente indisponível.');
  return t.id;
}

r.use(ah(async (req, _res, next) => {
  const slug = v.slug.safeParse(req.params.slug);
  if (!slug.success) throw notFound('Empresa não encontrada.');
  req.tenantId = await tenantBySlug(slug.data);
  next();
}));

const tx = (req, fn) => withTenant(req.tenantId, fn);

r.get('/', ah(async (req, res) => {
  const out = await tx(req, async (db) => {
    const t = await db.one('SELECT name, slug, phone, email, address, timezone, branding, settings FROM tenants WHERE id=$1', [req.tenantId]);
    const s = (await loadTenantCtx(db, req.tenantId)).settings;
    const services = await db.many(
      `SELECT s.id, s.name, s.description, s.image_url, s.price_cents, s.duration_min, c.name AS category,
              COALESCE((SELECT array_agg(ss.staff_id) FROM staff_services ss JOIN staff st ON st.id=ss.staff_id
                         WHERE ss.service_id=s.id AND st.active AND st.bookable_online), '{}') AS staff_ids
         FROM services s LEFT JOIN service_categories c ON c.id=s.category_id
        WHERE s.active AND s.bookable_online ORDER BY c.sort NULLS LAST, c.name NULLS LAST, s.sort, s.name`);
    const staff = await db.many(
      `SELECT id, name, specialty, bio, photo_url FROM staff WHERE active AND bookable_online ORDER BY sort, name`);
    const plan = await loadPlan(db, req.tenantId);
    return {
      name: t.name, slug: t.slug, phone: t.phone, email: t.email, address: t.address, timezone: t.timezone,
      branding: resolveBranding(t.branding),
      settings: {
        hours: s.hours, max_days_ahead: s.max_days_ahead, min_advance_minutes: s.min_advance_minutes,
        cancellation_policy: s.cancellation_policy, allow_client_cancel: s.allow_client_cancel,
        cancel_min_hours: s.cancel_min_hours, allow_choose_staff: s.allow_choose_staff && plan.features.staff !== false,
      },
      services: services.filter((x) => x.staff_ids.length),
      staff,
    };
  });
  const client = await loadClient(req, req.tenantId);
  res.json({ ...out, client });
}));

r.get('/availability', ah(async (req, res) => {
  const q = z.object({ serviceId: v.uuid, staffId: v.uuid.optional(), date: v.date }).parse(req.query);
  const slots = await tx(req, async (db) => {
    const tenant = await loadTenantCtx(db, req.tenantId);
    return computeSlots(db, tenant, { serviceId: q.serviceId, staffId: q.staffId ?? null, date: q.date, publicOnly: true });
  });
  res.json(slots.map((s) => ({ time: s.time, startsAt: s.startsAt, staffIds: s.staffIds })));
}));

/** Dias com horários livres num mês (para destacar no calendário). */
r.get('/days', ah(async (req, res) => {
  const q = z.object({ serviceId: v.uuid, staffId: v.uuid.optional(), month: z.string().regex(/^\d{4}-\d{2}$/) }).parse(req.query);
  const days = await tx(req, async (db) => {
    const tenant = await loadTenantCtx(db, req.tenantId);
    const start = DateTime.fromISO(`${q.month}-01`, { zone: tenant.timezone });
    const today = DateTime.now().setZone(tenant.timezone).startOf('day');
    const out = [];
    for (let d = start; d.month === start.month; d = d.plus({ days: 1 })) {
      if (d < today || d > today.plus({ days: tenant.settings.max_days_ahead })) continue;
      const slots = await computeSlots(db, tenant, { serviceId: q.serviceId, staffId: q.staffId ?? null, date: d.toISODate(), publicOnly: true });
      if (slots.length) out.push(d.toISODate());
    }
    return out;
  });
  res.json(days);
}));

const bookSchema = z.object({
  serviceId: v.uuid,
  staffId: v.uuid.nullable().optional(),
  startsAt: z.string().datetime({ offset: true }),
  name: v.name,
  phone: v.phone,
  email: v.email.optional().nullable().or(z.literal('').transform(() => null)),
  notes: v.optText(500),
  password: v.password.optional(),  // cadastro opcional
});

r.post('/book', bookLimiter, ah(async (req, res) => {
  const d = bookSchema.parse(req.body);
  const sessionClient = await loadClient(req, req.tenantId);
  const result = await tx(req, async (db) => {
    const tenant = await loadTenantCtx(db, req.tenantId);
    const plan = await loadPlan(db, req.tenantId);

    // Cliente: sessão ativa > telefone existente > novo cadastro
    let client = sessionClient
      ? await db.one('SELECT * FROM clients WHERE id=$1', [sessionClient.id])
      : await db.one('SELECT * FROM clients WHERE phone=$1', [d.phone]);
    if (client?.status === 'blocked') throw badRequest('Não foi possível concluir o agendamento online. Entre em contato com a empresa.');
    if (!client) {
      const count = await db.val('SELECT count(*) FROM clients');
      if (plan.limits?.max_clients != null && count >= plan.limits.max_clients) {
        throw badRequest('Agendamentos online indisponíveis no momento. Entre em contato com a empresa.');
      }
      client = await db.one(
        `INSERT INTO clients (tenant_id, name, phone, email, password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [req.tenantId, d.name, d.phone, d.email ?? null, d.password ? await hashPassword(d.password) : null],
      );
    } else if (d.password && !client.password_hash && !sessionClient) {
      // telefone já cadastrado pela empresa: cria a conta opcional sem sobrescrever dados existentes
      await db.query('UPDATE clients SET password_hash=$2, email=COALESCE(email,$3) WHERE id=$1', [client.id, await hashPassword(d.password), d.email ?? null]);
    }

    // Profissional: escolhido ou o primeiro disponível com menos atendimentos no dia
    let staffId = d.staffId ?? null;
    if (!staffId) {
      const local = DateTime.fromISO(d.startsAt).setZone(tenant.timezone);
      const slots = await computeSlots(db, tenant, { serviceId: d.serviceId, date: local.toISODate(), publicOnly: true });
      const slot = slots.find((s) => s.time === local.toFormat('HH:mm'));
      if (!slot) throw conflict('Este horário não está mais disponível. Escolha outro.');
      const loads = await db.many(
        `SELECT staff_id, count(*)::int n FROM appointments WHERE staff_id = ANY($1) AND status IN ('scheduled','confirmed')
           AND (starts_at AT TIME ZONE $2)::date = $3 GROUP BY staff_id`, [slot.staffIds, tenant.timezone, local.toISODate()]);
      const load = Object.fromEntries(loads.map((l) => [l.staff_id, l.n]));
      staffId = [...slot.staffIds].sort((a, b) => (load[a] ?? 0) - (load[b] ?? 0))[0];
    }

    const { appointment, manageToken } = await createAppointment(db, tenant, plan, {
      clientId: client.id, serviceId: d.serviceId, staffId, startsAt: d.startsAt, notes: d.notes,
    }, { source: 'public', publicOnly: true });
    await audit(db, { ip: req.ip, auth: { kind: 'client', subjectId: client.id, tenantId: req.tenantId, name: client.name } },
      'appointment.public_create', 'appointment', appointment.id);
    return { appointment, manageToken, clientId: client.id, createdAccount: Boolean(d.password) };
  });
  if (result.createdAccount && !sessionClient) {
    await createSession(req, res, { kind: 'client', subjectId: result.clientId, tenantId: req.tenantId });
  }
  notifyLater(req.tenantId, result.appointment.id, 'confirmation');
  res.status(201).json({ code: result.appointment.code, token: result.manageToken, status: result.appointment.status });
}));

async function publicAppointment(db, where, params) {
  return db.one(
    `SELECT a.id, a.code, a.starts_at, a.ends_at, a.status, a.price_cents, a.manage_token, a.client_id,
            s.name AS service_name, st.name AS staff_name, c.name AS client_name
       FROM appointments a JOIN services s ON s.id=a.service_id JOIN staff st ON st.id=a.staff_id JOIN clients c ON c.id=a.client_id
      WHERE ${where}`, params);
}

function strip(a) { const { manage_token, client_id, id, ...rest } = a; return rest; }

/** Consulta de agendamento pelo código + token secreto enviado ao cliente. */
r.get('/appointments/:code', ah(async (req, res) => {
  const token = z.string().min(10).parse(req.query.token);
  const a = await tx(req, (db) => publicAppointment(db, 'a.code=$1', [String(req.params.code).toUpperCase()]));
  if (!a || a.manage_token !== sha256(token)) throw notFound('Agendamento não encontrado.');
  res.json(strip(a));
}));

async function cancelAsClient(req, a) {
  return tx(req, async (db) => {
    const tenant = await loadTenantCtx(db, req.tenantId);
    if (!tenant.settings.allow_client_cancel) throw badRequest('Esta empresa não permite cancelamento online. Entre em contato.');
    if (!ACTIVE.includes(a.status)) throw badRequest('Este agendamento não pode mais ser cancelado.');
    const limit = DateTime.fromJSDate(a.starts_at).minus({ hours: tenant.settings.cancel_min_hours });
    if (DateTime.now() > limit) {
      throw badRequest(`Cancelamentos online são permitidos até ${tenant.settings.cancel_min_hours}h antes do horário.`);
    }
    await changeStatus(db, a.id, 'canceled', 'Cancelado pelo cliente');
    await audit(db, { ip: req.ip, auth: { kind: 'client', subjectId: a.client_id, tenantId: req.tenantId } }, 'appointment.client_cancel', 'appointment', a.id);
  });
}

r.post('/appointments/:code/cancel', bookLimiter, ah(async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const a = await tx(req, (db) => publicAppointment(db, 'a.code=$1', [String(req.params.code).toUpperCase()]));
  if (!a || a.manage_token !== sha256(token)) throw notFound('Agendamento não encontrado.');
  await cancelAsClient(req, a);
  notifyLater(req.tenantId, a.id, 'cancellation');
  res.json({ ok: true });
}));

// Conta opcional do cliente --------------------------------------------------------------
r.post('/client/register', bookLimiter, ah(async (req, res) => {
  const d = z.object({ name: v.name, phone: v.phone, email: v.email.optional().nullable(), password: v.password }).parse(req.body);
  const client = await tx(req, async (db) => {
    const existing = await db.one('SELECT id, password_hash FROM clients WHERE phone=$1', [d.phone]);
    if (existing?.password_hash) throw conflict('Este telefone já possui conta. Faça login.');
    if (existing) {
      return db.one('UPDATE clients SET password_hash=$2, email=COALESCE(email,$3) WHERE id=$1 RETURNING id',
        [existing.id, await hashPassword(d.password), d.email ?? null]);
    }
    return db.one('INSERT INTO clients (tenant_id, name, phone, email, password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [req.tenantId, d.name, d.phone, d.email ?? null, await hashPassword(d.password)]);
  });
  await createSession(req, res, { kind: 'client', subjectId: client.id, tenantId: req.tenantId });
  res.status(201).json({ ok: true });
}));

r.post('/client/login', bookLimiter, ah(async (req, res) => {
  const d = z.object({ phone: v.phone, password: z.string().min(1).max(200) }).parse(req.body);
  const c = await tx(req, (db) => db.one('SELECT id, password_hash, status FROM clients WHERE phone=$1', [d.phone]));
  if (!c || !(await verifyPassword(d.password, c.password_hash)) || c.status === 'blocked') {
    throw unauthorized('Telefone ou senha incorretos.');
  }
  await createSession(req, res, { kind: 'client', subjectId: c.id, tenantId: req.tenantId });
  res.json({ ok: true });
}));

r.post('/client/logout', ah(async (req, res) => {
  await destroySession(req, res, 'client');
  res.json({ ok: true });
}));

r.get('/client/appointments', ah(async (req, res) => {
  const client = await loadClient(req, req.tenantId);
  if (!client) throw unauthorized();
  const rows = await tx(req, (db) => db.many(
    `SELECT a.code, a.starts_at, a.status, a.price_cents, s.name AS service_name, st.name AS staff_name
       FROM appointments a JOIN services s ON s.id=a.service_id JOIN staff st ON st.id=a.staff_id
      WHERE a.client_id=$1 ORDER BY a.starts_at DESC LIMIT 50`, [client.id]));
  res.json({ client, appointments: rows });
}));

r.post('/client/appointments/:code/cancel', ah(async (req, res) => {
  const client = await loadClient(req, req.tenantId);
  if (!client) throw unauthorized();
  const a = await tx(req, (db) => publicAppointment(db, 'a.code=$1 AND a.client_id=$2', [String(req.params.code).toUpperCase(), client.id]));
  if (!a) throw notFound('Agendamento não encontrado.');
  await cancelAsClient(req, a);
  notifyLater(req.tenantId, a.id, 'cancellation');
  res.json({ ok: true });
}));

export default r;
