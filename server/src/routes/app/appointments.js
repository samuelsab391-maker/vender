import { Router } from 'express';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah, badRequest, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { assertFeature, loadPlan } from '../../lib/plans.js';
import * as v from '../../lib/validators.js';
import { requirePerm } from '../../middleware/auth.js';
import { computeSlots, loadTenantCtx } from '../../services/availability.js';
import {
  APPOINTMENT_SELECT, changeStatus, createAppointment, rescheduleAppointment,
} from '../../services/appointments.js';
import { appointmentVars, notifyLater, render, waMeLink, EVENTS } from '../../services/notifications.js';

const r = Router();
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);

/** Funcionário sem "ver agenda de todos" só enxerga/gerencia a própria agenda. */
function ownScope(req) {
  if (req.auth.permissions.has('appointments.view_all')) return null;
  if (!req.auth.staffId) throw forbidden('Seu usuário não está vinculado a um profissional.');
  return req.auth.staffId;
}

async function loadScoped(db, req, id) {
  const a = await db.one(`${APPOINTMENT_SELECT} WHERE a.id=$1`, [id]);
  if (!a) throw notFound('Agendamento não encontrado.');
  const own = ownScope(req);
  if (own && a.staff_id !== own) throw forbidden();
  return a;
}

r.get('/', ah(async (req, res) => {
  const q = z.object({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    staffId: v.uuid.optional(),
    clientId: v.uuid.optional(),
    status: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(1000).default(500),
  }).parse(req.query);
  const own = ownScope(req);
  const params = [];
  const where = [];
  const add = (sql, val) => { params.push(val); where.push(sql.replace('?', `$${params.length}`)); };
  if (q.from) add('a.starts_at >= ?', q.from);
  if (q.to) add('a.starts_at < ?', q.to);
  if (own) add('a.staff_id = ?', own);
  else if (q.staffId) add('a.staff_id = ?', q.staffId);
  if (q.clientId) add('a.client_id = ?', q.clientId);
  if (q.status) add('a.status = ANY(?)', q.status.split(','));
  params.push(q.limit);
  const rows = await tx(req, (db) => db.many(
    `${APPOINTMENT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.starts_at LIMIT $${params.length}`,
    params,
  ));
  res.json(rows);
}));

r.get('/availability', ah(async (req, res) => {
  const q = z.object({ serviceId: v.uuid, staffId: v.uuid.optional(), date: v.date, excludeId: v.uuid.optional() }).parse(req.query);
  const own = ownScope(req);
  const slots = await tx(req, async (db) => {
    const tenant = await loadTenantCtx(db, req.auth.tenantId);
    return computeSlots(db, tenant, {
      serviceId: q.serviceId, staffId: own ?? q.staffId ?? null, date: q.date, excludeAppointmentId: q.excludeId ?? null,
    });
  });
  res.json(slots);
}));

r.get('/:id', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const data = await tx(req, async (db) => {
    const a = await loadScoped(db, req, id);
    const payments = await db.many('SELECT * FROM payments WHERE appointment_id=$1 ORDER BY created_at', [id]);
    const notifications = await db.many('SELECT id, event, status, error, created_at FROM notifications WHERE appointment_id=$1 ORDER BY created_at DESC', [id]);
    return { ...a, payments, notifications };
  });
  res.json(data);
}));

const createSchema = z.object({
  clientId: v.uuid,
  serviceId: v.uuid,
  staffId: v.uuid,
  startsAt: z.string().datetime({ offset: true }),
  priceCents: v.cents.optional(),
  notes: v.optText(1000),
  force: z.boolean().default(false),
  recurrence: z.object({
    frequency: z.enum(['weekly', 'biweekly', 'monthly']),
    count: z.number().int().min(2).max(52),
  }).optional(),
});

r.post('/', requirePerm('appointments.manage'), ah(async (req, res) => {
  const data = createSchema.parse(req.body);
  const own = ownScope(req);
  if (own && data.staffId !== own) throw forbidden('Você só pode agendar na sua própria agenda.');
  if (data.force && !req.auth.permissions.has('appointments.view_all')) throw forbidden('Sem permissão para encaixes fora da grade.');

  const result = await tx(req, async (db) => {
    const tenant = await loadTenantCtx(db, req.auth.tenantId);
    const plan = await loadPlan(db, req.auth.tenantId);
    if (data.recurrence) {
      assertFeature(plan, 'recurring');
      if (!tenant.settings.allow_recurring) throw badRequest('Agendamentos recorrentes estão desabilitados nas configurações.');
    }
    const occurrences = [DateTime.fromISO(data.startsAt)];
    if (data.recurrence) {
      const step = { weekly: { weeks: 1 }, biweekly: { weeks: 2 }, monthly: { months: 1 } }[data.recurrence.frequency];
      for (let i = 1; i < data.recurrence.count; i++) {
        occurrences.push(DateTime.fromISO(data.startsAt).setZone(tenant.timezone).plus(
          Object.fromEntries(Object.entries(step).map(([k, n]) => [k, n * i])),
        ));
      }
    }
    const group = data.recurrence ? randomUUID() : null;
    const created = [];
    for (const occ of occurrences) {
      // Recorrência é tudo-ou-nada: qualquer conflito desfaz a transação e é informado.
      try {
        const { appointment } = await createAppointment(db, tenant, plan, {
          ...data, startsAt: occ.toUTC().toISO(), recurrenceGroup: group,
        }, { actorId: req.auth.subjectId });
        created.push(appointment);
      } catch (e) {
        if (created.length) {
          const when = occ.setZone(tenant.timezone).toFormat('dd/LL/yyyy HH:mm');
          e.message = `Ocorrência de ${when}: ${e.message}`;
        }
        throw e;
      }
    }
    await audit(db, req, 'appointment.create', 'appointment', created[0].id, { count: created.length });
    return created;
  });
  for (const a of result) notifyLater(req.auth.tenantId, a.id, 'confirmation');
  res.status(201).json(result.length === 1 ? result[0] : { recurrence: true, appointments: result });
}));

r.patch('/:id', requirePerm('appointments.manage'), ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const data = z.object({ notes: v.optText(1000), priceCents: v.cents.optional() }).parse(req.body);
  const row = await tx(req, async (db) => {
    await loadScoped(db, req, id);
    const a = await db.one(
      `UPDATE appointments SET notes = COALESCE($2, notes), price_cents = COALESCE($3, price_cents) WHERE id=$1 RETURNING *`,
      [id, data.notes ?? null, data.priceCents ?? null],
    );
    await audit(db, req, 'appointment.update', 'appointment', id, data);
    return a;
  });
  res.json(row);
}));

r.post('/:id/reschedule', requirePerm('appointments.manage'), ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const data = z.object({
    startsAt: z.string().datetime({ offset: true }), staffId: v.uuid.optional(), force: z.boolean().default(false),
  }).parse(req.body);
  const own = ownScope(req);
  if (own && data.staffId && data.staffId !== own) throw forbidden();
  if (data.force && !req.auth.permissions.has('appointments.view_all')) throw forbidden('Sem permissão para encaixes fora da grade.');
  const row = await tx(req, async (db) => {
    const before = await loadScoped(db, req, id);
    const tenant = await loadTenantCtx(db, req.auth.tenantId);
    const a = await rescheduleAppointment(db, tenant, id, data);
    await audit(db, req, 'appointment.reschedule', 'appointment', id, { from: before.starts_at, to: a.starts_at });
    return a;
  });
  notifyLater(req.auth.tenantId, id, 'reschedule');
  res.json(row);
}));

r.post('/:id/status', requirePerm('appointments.manage'), ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const { status, reason } = z.object({
    status: z.enum(['scheduled', 'confirmed', 'completed', 'canceled', 'no_show']),
    reason: v.optText(300),
  }).parse(req.body);
  const row = await tx(req, async (db) => {
    await loadScoped(db, req, id);
    const a = await changeStatus(db, id, status, reason);
    await audit(db, req, `appointment.${status}`, 'appointment', id, reason ? { reason } : undefined);
    return a;
  });
  if (status === 'canceled') notifyLater(req.auth.tenantId, id, 'cancellation');
  if (status === 'completed') notifyLater(req.auth.tenantId, id, 'thanks');
  res.json(row);
}));

/** Gera link oficial wa.me com a mensagem do modelo, para envio manual pelo atendente. */
r.get('/:id/whatsapp-link', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const event = z.enum(Object.keys(EVENTS)).parse(req.query.event ?? 'confirmation');
  const out = await tx(req, async (db) => {
    await loadScoped(db, req, id);
    const info = await appointmentVars(db, id);
    const tpl = await db.one('SELECT body FROM message_templates WHERE event=$1', [event]);
    const text = render(tpl?.body ?? '', info.vars);
    return { url: waMeLink(info.phone, text), text };
  });
  res.json(out);
}));

export default r;
