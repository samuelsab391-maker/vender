import { DateTime } from 'luxon';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { randomToken, sha256, shortCode } from '../lib/security.js';
import { assertLimit } from '../lib/plans.js';
import { findConflicts, isSlotFree } from './availability.js';

export const ACTIVE = ['scheduled', 'confirmed'];

async function loadServiceForStaff(db, serviceId, staffId) {
  const svc = await db.one('SELECT id, name, price_cents, duration_min, active FROM services WHERE id=$1', [serviceId]);
  if (!svc) throw badRequest('Serviço não encontrado.');
  if (!svc.active) throw badRequest('Este serviço está inativo.');
  const st = await db.one('SELECT id, active FROM staff WHERE id=$1', [staffId]);
  if (!st || !st.active) throw badRequest('Profissional indisponível.');
  const enabled = await db.one('SELECT 1 FROM staff_services WHERE staff_id=$1 AND service_id=$2', [staffId, serviceId]);
  if (!enabled) throw badRequest('Este profissional não realiza o serviço selecionado.');
  return svc;
}

/**
 * Valida o horário. `force` (somente equipe interna) permite horários fora do expediente/grade,
 * mas NUNCA permite sobreposição com outro atendimento ou bloqueio.
 */
async function assertAvailable(db, tenant, { serviceId, staffId, startsAt, blockedUntil, excludeAppointmentId, publicOnly, force }) {
  if (!force) {
    const free = await isSlotFree(db, tenant, { serviceId, staffId, startsAt, excludeAppointmentId, publicOnly });
    if (!free) throw conflict('Horário indisponível para este profissional. Escolha outro horário.');
    return;
  }
  const { appts, blocks } = await findConflicts(db, { staffId, startsAt, blockedUntil, excludeAppointmentId });
  if (appts.length) throw conflict(`Conflito com o atendimento de ${appts[0].client_name}.`);
  if (blocks.length) throw conflict(`Horário bloqueado${blocks[0].reason ? `: ${blocks[0].reason}` : ''}.`);
}

export async function createAppointment(db, tenant, plan, input, { actorId = null, source = 'admin', publicOnly = false } = {}) {
  const { clientId, serviceId, staffId, startsAt, notes = null, force = false } = input;
  await assertLimit(db, plan, 'max_appointments_month');
  const svc = await loadServiceForStaff(db, serviceId, staffId);
  const client = await db.one('SELECT id, status FROM clients WHERE id=$1', [clientId]);
  if (!client) throw badRequest('Cliente não encontrado.');
  if (client.status === 'blocked') throw badRequest('Este cliente está bloqueado para novos agendamentos.');

  const start = DateTime.fromISO(startsAt, { zone: 'utc' });
  if (!start.isValid) throw badRequest('Data/hora inválida.');
  const duration = input.durationMin ?? svc.duration_min;
  const end = start.plus({ minutes: duration });
  const blockedUntil = end.plus({ minutes: tenant.settings.buffer_minutes });

  await assertAvailable(db, tenant, {
    serviceId, staffId, startsAt: start.toISO(), blockedUntil: blockedUntil.toISO(), publicOnly, force,
  });

  const token = randomToken(24);
  const status = source === 'public' && !tenant.settings.auto_confirm ? 'scheduled' : 'confirmed';
  let row;
  for (let attempt = 0; attempt < 3 && !row; attempt++) {
    try {
      row = await db.one(
        `INSERT INTO appointments (tenant_id, code, manage_token, client_id, service_id, staff_id, starts_at, ends_at,
                                   blocked_until, status, price_cents, notes, source, recurrence_group, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
        [tenant.id, shortCode(), sha256(token), clientId, serviceId, staffId, start.toISO(), end.toISO(),
          blockedUntil.toISO(), status, input.priceCents ?? svc.price_cents, notes, source,
          input.recurrenceGroup ?? null, actorId],
      );
    } catch (e) {
      if (e.code === '23505' && e.constraint === 'appointments_tenant_id_code_key') continue; // colisão de código
      throw e;
    }
  }
  return { appointment: row, manageToken: token };
}

export async function rescheduleAppointment(db, tenant, id, { startsAt, staffId, force = false, publicOnly = false }) {
  const a = await db.one('SELECT * FROM appointments WHERE id=$1 FOR UPDATE', [id]);
  if (!a) throw notFound('Agendamento não encontrado.');
  if (!ACTIVE.includes(a.status)) throw badRequest('Somente agendamentos ativos podem ser reagendados.');
  const newStaff = staffId ?? a.staff_id;
  const svc = await loadServiceForStaff(db, a.service_id, newStaff);
  const start = DateTime.fromISO(startsAt, { zone: 'utc' });
  if (!start.isValid) throw badRequest('Data/hora inválida.');
  const durationMin = Math.round((a.ends_at - a.starts_at) / 60000) || svc.duration_min;
  const end = start.plus({ minutes: durationMin });
  const blockedUntil = end.plus({ minutes: tenant.settings.buffer_minutes });
  await assertAvailable(db, tenant, {
    serviceId: a.service_id, staffId: newStaff, startsAt: start.toISO(), blockedUntil: blockedUntil.toISO(),
    excludeAppointmentId: id, publicOnly, force,
  });
  return db.one(
    `UPDATE appointments SET starts_at=$2, ends_at=$3, blocked_until=$4, staff_id=$5, reminder_sent_at=NULL
      WHERE id=$1 RETURNING *`,
    [id, start.toISO(), end.toISO(), blockedUntil.toISO(), newStaff],
  );
}

const TRANSITIONS = {
  scheduled: ['confirmed', 'canceled', 'completed', 'no_show'],
  confirmed: ['scheduled', 'canceled', 'completed', 'no_show'],
  completed: ['confirmed'],     // permite desfazer engano
  no_show: ['confirmed'],
  canceled: [],
};

export async function changeStatus(db, id, status, reason = null) {
  const a = await db.one('SELECT * FROM appointments WHERE id=$1 FOR UPDATE', [id]);
  if (!a) throw notFound('Agendamento não encontrado.');
  if (a.status === status) return a;
  if (!TRANSITIONS[a.status].includes(status)) {
    throw badRequest('Mudança de status não permitida para este agendamento.');
  }
  return db.one(
    `UPDATE appointments SET status=$2, cancel_reason = CASE WHEN $2='canceled' THEN $3 ELSE cancel_reason END
      WHERE id=$1 RETURNING *`,
    [id, status, reason],
  );
}

/** Lista com dados relacionados (para agenda e listagens). */
export const APPOINTMENT_SELECT = `
  SELECT a.id, a.code, a.starts_at, a.ends_at, a.status, a.price_cents, a.notes, a.source, a.cancel_reason,
         a.recurrence_group, a.created_at,
         c.id AS client_id, c.name AS client_name, c.phone AS client_phone,
         s.id AS service_id, s.name AS service_name, s.duration_min,
         st.id AS staff_id, st.name AS staff_name, st.color AS staff_color,
         COALESCE((SELECT sum(p.amount_cents) FROM payments p WHERE p.appointment_id=a.id AND p.status='paid'),0)::int AS paid_cents
    FROM appointments a
    JOIN clients c ON c.id = a.client_id
    JOIN services s ON s.id = a.service_id
    JOIN staff st ON st.id = a.staff_id`;
