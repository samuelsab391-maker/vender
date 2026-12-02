import { DateTime } from 'luxon';
import { resolveSettings } from '../lib/tenantDefaults.js';

const toMin = (hhmm) => { const [h, m] = hhmm.slice(0, 5).split(':').map(Number); return h * 60 + m; };

function intersect(a, b) {
  const out = [];
  for (const x of a) for (const y of b) {
    const s = Math.max(x[0], y[0]); const e = Math.min(x[1], y[1]);
    if (e > s) out.push([s, e]);
  }
  return out.sort((p, q) => p[0] - q[0]);
}

/** Carrega dados da empresa necessários para calcular disponibilidade. */
export async function loadTenantCtx(db, tenantId) {
  const t = await db.one('SELECT id, name, slug, timezone, settings FROM tenants WHERE id=$1', [tenantId]);
  return { ...t, settings: resolveSettings(t.settings) };
}

/**
 * Calcula horários livres para um serviço numa data (no fuso da empresa).
 * Considera: expediente da empresa, expediente individual, pausas, feriados, bloqueios,
 * agendamentos existentes, intervalo entre atendimentos, antecedência mínima e limite de dias.
 *
 * @returns {Promise<Array<{ time: string, startsAt: string, staffIds: string[] }>>}
 */
export async function computeSlots(db, tenant, {
  serviceId, staffId = null, date, excludeAppointmentId = null, publicOnly = false, enforceRules = true,
  durationOverride = null,
}) {
  const s = tenant.settings;
  const zone = tenant.timezone;
  const day = DateTime.fromISO(date, { zone });
  if (!day.isValid) return [];
  const now = DateTime.now().setZone(zone);

  if (enforceRules) {
    if (day < now.startOf('day')) return [];
    if (day > now.startOf('day').plus({ days: s.max_days_ahead })) return [];
  }

  const service = await db.one(
    `SELECT id, duration_min, active, bookable_online FROM services WHERE id=$1`, [serviceId],
  );
  if (!service || !service.active || (publicOnly && !service.bookable_online)) return [];
  const duration = durationOverride ?? service.duration_min;

  const holiday = await db.one('SELECT 1 FROM holidays WHERE date=$1', [date]);
  if (holiday && enforceRules) return [];

  const weekday = day.weekday % 7; // luxon: 1=seg ... 7=dom -> 0=dom
  const business = (s.hours[String(weekday)] || []).map((i) => [toMin(i.start), toMin(i.end)]);
  if (!business.length && enforceRules) return [];

  const staffRows = await db.many(
    `SELECT st.id FROM staff st JOIN staff_services ss ON ss.staff_id = st.id AND ss.service_id = $1
      WHERE st.active ${publicOnly ? 'AND st.bookable_online' : ''} ${staffId ? 'AND st.id = $2' : ''}
      ORDER BY st.sort, st.name`,
    staffId ? [serviceId, staffId] : [serviceId],
  );
  if (!staffRows.length) return [];
  const staffIds = staffRows.map((r) => r.id);

  const dayStart = day.startOf('day');
  const dayEnd = dayStart.plus({ days: 1 });

  // Consultas sequenciais: um cliente do pool não executa consultas em paralelo dentro da transação.
  const hours = await db.many('SELECT staff_id, weekday, start_time, end_time FROM staff_hours WHERE staff_id = ANY($1)', [staffIds]);
  const appts = await db.many(
      `SELECT staff_id, starts_at, blocked_until FROM appointments
        WHERE staff_id = ANY($1) AND status IN ('scheduled','confirmed')
          AND starts_at < $3 AND blocked_until > $2 AND ($4::uuid IS NULL OR id <> $4)`,
      [staffIds, dayStart.toISO(), dayEnd.toISO(), excludeAppointmentId],
    );
  const blocks = await db.many(
      `SELECT staff_id, starts_at, ends_at FROM time_blocks
        WHERE (staff_id IS NULL OR staff_id = ANY($1)) AND starts_at < $3 AND ends_at > $2`,
      [staffIds, dayStart.toISO(), dayEnd.toISO()],
    );

  const toDayMin = (d) => {
    const dt = DateTime.fromJSDate(d).setZone(zone);
    return Math.round(dt.diff(dayStart, 'minutes').minutes);
  };

  const minStart = enforceRules ? now.plus({ minutes: s.min_advance_minutes }) : null;
  const byTime = new Map();

  for (const sid of staffIds) {
    const own = hours.filter((h) => h.staff_id === sid);
    let work;
    if (!own.length) work = business; // sem expediente individual: segue o da empresa
    else {
      const today = own.filter((h) => h.weekday === weekday).map((h) => [toMin(h.start_time), toMin(h.end_time)]);
      work = enforceRules ? intersect(today, business) : today;
    }
    if (!enforceRules && !work.length) work = [[0, 24 * 60]];

    const busy = [
      ...appts.filter((a) => a.staff_id === sid).map((a) => [toDayMin(a.starts_at), toDayMin(a.blocked_until)]),
      ...blocks.filter((b) => !b.staff_id || b.staff_id === sid).map((b) => [toDayMin(b.starts_at), toDayMin(b.ends_at)]),
    ];

    for (const [ws, we] of work) {
      for (let t = ws; t + duration <= we; t += s.slot_step_minutes) {
        const end = t + duration + s.buffer_minutes;
        if (busy.some(([bs, be]) => t < be && end > bs)) continue;
        const startsAt = dayStart.plus({ minutes: t });
        if (minStart && startsAt < minStart) continue;
        const key = startsAt.toFormat('HH:mm');
        if (!byTime.has(key)) byTime.set(key, { time: key, startsAt: startsAt.toUTC().toISO(), staffIds: [] });
        byTime.get(key).staffIds.push(sid);
      }
    }
  }
  return [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time));
}

/** Verifica se um início específico está livre para o profissional (mesmas regras do cálculo). */
export async function isSlotFree(db, tenant, { serviceId, staffId, startsAt, excludeAppointmentId, publicOnly, enforceRules = true }) {
  const local = DateTime.fromISO(startsAt).setZone(tenant.timezone);
  const slots = await computeSlots(db, tenant, {
    serviceId, staffId, date: local.toISODate(), excludeAppointmentId, publicOnly, enforceRules,
  });
  return slots.some((sl) => sl.time === local.toFormat('HH:mm') && sl.staffIds.includes(staffId));
}

/** Conflitos diretos (agendamentos ativos e bloqueios), usado quando o admin força um horário fora da grade. */
export async function findConflicts(db, { staffId, startsAt, blockedUntil, excludeAppointmentId }) {
  const appts = await db.many(
    `SELECT a.id, a.starts_at, c.name AS client_name FROM appointments a JOIN clients c ON c.id=a.client_id
      WHERE a.staff_id=$1 AND a.status IN ('scheduled','confirmed') AND a.starts_at < $3 AND a.blocked_until > $2
        AND ($4::uuid IS NULL OR a.id <> $4)`,
    [staffId, startsAt, blockedUntil, excludeAppointmentId ?? null],
  );
  const blocks = await db.many(
    `SELECT id, starts_at, ends_at, reason FROM time_blocks
      WHERE (staff_id IS NULL OR staff_id=$1) AND starts_at < $3 AND ends_at > $2`,
    [staffId, startsAt, blockedUntil],
  );
  return { appts, blocks };
}
