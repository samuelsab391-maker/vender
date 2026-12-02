import { Router } from 'express';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah, badRequest, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { assertLimit, loadPlan } from '../../lib/plans.js';
import { brandingSchema } from '../../lib/tenantDefaults.js';
import * as v from '../../lib/validators.js';
import { requirePerm } from '../../middleware/auth.js';

const r = Router();
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);
const manage = requirePerm('staff.manage');

r.get('/', ah(async (req, res) => {
  const rows = await tx(req, (db) => db.many(
    `SELECT st.*,
       COALESCE((SELECT array_agg(ss.service_id) FROM staff_services ss WHERE ss.staff_id=st.id), '{}') AS service_ids,
       COALESCE((SELECT json_agg(json_build_object('weekday',h.weekday,'start',to_char(h.start_time,'HH24:MI'),'end',to_char(h.end_time,'HH24:MI')) ORDER BY h.weekday,h.start_time)
                   FROM staff_hours h WHERE h.staff_id=st.id), '[]') AS hours,
       (SELECT u.id FROM users u WHERE u.staff_id=st.id LIMIT 1) AS user_id
     FROM staff st ORDER BY st.sort, st.name`,
  ));
  res.json(rows);
}));

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const staffSchema = z.object({
  name: v.name,
  specialty: v.optText(120),
  bio: v.optText(1000),
  email: v.email.optional().nullable().or(z.literal('').transform(() => null)),
  phone: v.phone.optional().nullable().or(z.literal('').transform(() => null)),
  photo_url: brandingSchema.shape.logo_url.optional().nullable(),
  color: hex.default('#6366f1'),
  active: z.boolean().default(true),
  bookable_online: z.boolean().default(true),
  sort: z.number().int().default(0),
  service_ids: z.array(v.uuid).default([]),
});

async function setServices(db, tenantId, staffId, ids) {
  await db.query('DELETE FROM staff_services WHERE staff_id=$1', [staffId]);
  if (!ids.length) return;
  const valid = await db.val('SELECT count(*) FROM services WHERE id = ANY($1)', [ids]);
  if (valid !== new Set(ids).size) throw badRequest('Serviço inválido na lista.');
  await db.query(
    `INSERT INTO staff_services (tenant_id, staff_id, service_id) SELECT $1, $2, unnest($3::uuid[]) ON CONFLICT DO NOTHING`,
    [tenantId, staffId, ids],
  );
}

r.post('/', manage, ah(async (req, res) => {
  const d = staffSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    await assertLimit(db, await loadPlan(db, req.auth.tenantId), 'max_staff');
    const s = await db.one(
      `INSERT INTO staff (tenant_id, name, specialty, bio, email, phone, photo_url, color, active, bookable_online, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [req.auth.tenantId, d.name, d.specialty, d.bio, d.email ?? null, d.phone ?? null, d.photo_url ?? null, d.color, d.active, d.bookable_online, d.sort],
    );
    await setServices(db, req.auth.tenantId, s.id, d.service_ids);
    await audit(db, req, 'staff.create', 'staff', s.id);
    return s;
  });
  res.status(201).json(row);
}));

r.put('/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = staffSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    const prev = await db.one('SELECT active FROM staff WHERE id=$1', [id]);
    if (!prev) throw notFound('Profissional não encontrado.');
    if (!prev.active && d.active) await assertLimit(db, await loadPlan(db, req.auth.tenantId), 'max_staff');
    const s = await db.one(
      `UPDATE staff SET name=$2, specialty=$3, bio=$4, email=$5, phone=$6, photo_url=$7, color=$8, active=$9,
              bookable_online=$10, sort=$11 WHERE id=$1 RETURNING *`,
      [id, d.name, d.specialty, d.bio, d.email ?? null, d.phone ?? null, d.photo_url ?? null, d.color, d.active, d.bookable_online, d.sort],
    );
    await setServices(db, req.auth.tenantId, id, d.service_ids);
    await audit(db, req, 'staff.update', 'staff', id);
    return s;
  });
  res.json(row);
}));

r.delete('/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const out = await tx(req, async (db) => {
    if (await db.one('SELECT 1 FROM appointments WHERE staff_id=$1 LIMIT 1', [id])) {
      await db.query('UPDATE staff SET active=false WHERE id=$1', [id]);
      await audit(db, req, 'staff.deactivate', 'staff', id);
      return { deleted: false, deactivated: true };
    }
    const del = await db.query('DELETE FROM staff WHERE id=$1', [id]);
    if (!del.rowCount) throw notFound('Profissional não encontrado.');
    await audit(db, req, 'staff.delete', 'staff', id);
    return { deleted: true };
  });
  res.json(out);
}));

// Expediente individual (lista vazia = segue o horário da empresa) ----------------------
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
r.put('/:id/hours', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const { hours } = z.object({
    hours: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: time, end: time })
      .refine((h) => h.end > h.start, 'Fim deve ser após o início')).max(42),
  }).parse(req.body);
  // impede intervalos sobrepostos no mesmo dia
  for (let d = 0; d < 7; d++) {
    const day = hours.filter((h) => h.weekday === d).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < day.length; i++) if (day[i].start < day[i - 1].end) throw badRequest('Há intervalos sobrepostos no mesmo dia.');
  }
  await tx(req, async (db) => {
    if (!(await db.one('SELECT 1 FROM staff WHERE id=$1', [id]))) throw notFound('Profissional não encontrado.');
    await db.query('DELETE FROM staff_hours WHERE staff_id=$1', [id]);
    for (const h of hours) {
      await db.query('INSERT INTO staff_hours (tenant_id, staff_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4,$5)',
        [req.auth.tenantId, id, h.weekday, h.start, h.end]);
    }
    await audit(db, req, 'staff.hours', 'staff', id);
  });
  res.json({ ok: true });
}));

// Bloqueios de horário ------------------------------------------------------------------
r.get('/blocks/list', ah(async (req, res) => {
  const q = z.object({ from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() }).parse(req.query);
  const rows = await tx(req, (db) => db.many(
    `SELECT b.*, st.name AS staff_name FROM time_blocks b LEFT JOIN staff st ON st.id=b.staff_id
      WHERE ($1::timestamptz IS NULL OR b.ends_at > $1) AND ($2::timestamptz IS NULL OR b.starts_at < $2)
      ORDER BY b.starts_at LIMIT 500`, [q.from ?? null, q.to ?? null],
  ));
  res.json(rows);
}));

r.post('/blocks', ah(async (req, res) => {
  const d = z.object({
    staff_id: v.uuid.nullable(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    reason: v.optText(200),
  }).refine((b) => new Date(b.ends_at) > new Date(b.starts_at), { message: 'Fim deve ser após o início', path: ['ends_at'] }).parse(req.body);
  // Funcionário pode bloquear apenas a própria agenda.
  if (!req.auth.permissions.has('staff.manage') && (d.staff_id === null || d.staff_id !== req.auth.staffId)) throw forbidden();
  const row = await tx(req, async (db) => {
    const b = await db.one(
      'INSERT INTO time_blocks (tenant_id, staff_id, starts_at, ends_at, reason) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [req.auth.tenantId, d.staff_id, d.starts_at, d.ends_at, d.reason],
    );
    await audit(db, req, 'block.create', 'time_block', b.id);
    return b;
  });
  res.status(201).json(row);
}));

r.delete('/blocks/:id', ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  await tx(req, async (db) => {
    const b = await db.one('SELECT * FROM time_blocks WHERE id=$1', [id]);
    if (!b) throw notFound();
    if (!req.auth.permissions.has('staff.manage') && b.staff_id !== req.auth.staffId) throw forbidden();
    await db.query('DELETE FROM time_blocks WHERE id=$1', [id]);
    await audit(db, req, 'block.delete', 'time_block', id);
  });
  res.json({ ok: true });
}));

export default r;
