import { Router } from 'express';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah, badRequest, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { assertLimit, loadPlan } from '../../lib/plans.js';
import { brandingSchema } from '../../lib/tenantDefaults.js';
import * as v from '../../lib/validators.js';
import { requirePerm } from '../../middleware/auth.js';

const r = Router();
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);
const manage = requirePerm('services.manage');

r.get('/', ah(async (req, res) => {
  const rows = await tx(req, (db) => db.many(
    `SELECT s.*, c.name AS category_name,
            COALESCE((SELECT array_agg(ss.staff_id) FROM staff_services ss WHERE ss.service_id=s.id), '{}') AS staff_ids
       FROM services s LEFT JOIN service_categories c ON c.id=s.category_id
      ORDER BY s.sort, s.name`,
  ));
  res.json(rows);
}));

const imageUrl = brandingSchema.shape.logo_url;
const serviceSchema = z.object({
  name: v.name,
  description: v.optText(2000),
  image_url: imageUrl.optional().nullable(),
  price_cents: v.cents,
  duration_min: z.number().int().min(5, 'Duração mínima de 5 minutos').max(720),
  category_id: v.uuid.optional().nullable(),
  active: z.boolean().default(true),
  bookable_online: z.boolean().default(true),
  sort: z.number().int().default(0),
  staff_ids: z.array(v.uuid).default([]),
});

async function setStaff(db, tenantId, serviceId, staffIds) {
  await db.query('DELETE FROM staff_services WHERE service_id=$1', [serviceId]);
  if (!staffIds.length) return;
  const valid = await db.val('SELECT count(*) FROM staff WHERE id = ANY($1)', [staffIds]);
  if (valid !== new Set(staffIds).size) throw badRequest('Profissional inválido na lista.');
  await db.query(
    `INSERT INTO staff_services (tenant_id, staff_id, service_id) SELECT $1, unnest($2::uuid[]), $3 ON CONFLICT DO NOTHING`,
    [tenantId, staffIds, serviceId],
  );
}

r.post('/', manage, ah(async (req, res) => {
  const d = serviceSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    await assertLimit(db, await loadPlan(db, req.auth.tenantId), 'max_services');
    const s = await db.one(
      `INSERT INTO services (tenant_id, name, description, image_url, price_cents, duration_min, category_id, active, bookable_online, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [req.auth.tenantId, d.name, d.description, d.image_url ?? null, d.price_cents, d.duration_min, d.category_id ?? null, d.active, d.bookable_online, d.sort],
    );
    await setStaff(db, req.auth.tenantId, s.id, d.staff_ids);
    await audit(db, req, 'service.create', 'service', s.id);
    return { ...s, staff_ids: d.staff_ids };
  });
  res.status(201).json(row);
}));

r.put('/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = serviceSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    const s = await db.one(
      `UPDATE services SET name=$2, description=$3, image_url=$4, price_cents=$5, duration_min=$6, category_id=$7,
              active=$8, bookable_online=$9, sort=$10 WHERE id=$1 RETURNING *`,
      [id, d.name, d.description, d.image_url ?? null, d.price_cents, d.duration_min, d.category_id ?? null, d.active, d.bookable_online, d.sort],
    );
    if (!s) throw notFound('Serviço não encontrado.');
    await setStaff(db, req.auth.tenantId, id, d.staff_ids);
    await audit(db, req, 'service.update', 'service', id);
    return { ...s, staff_ids: d.staff_ids };
  });
  res.json(row);
}));

r.delete('/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const out = await tx(req, async (db) => {
    if (await db.one('SELECT 1 FROM appointments WHERE service_id=$1 LIMIT 1', [id])) {
      await db.query('UPDATE services SET active=false WHERE id=$1', [id]);
      await audit(db, req, 'service.deactivate', 'service', id);
      return { deleted: false, deactivated: true };
    }
    const d = await db.query('DELETE FROM services WHERE id=$1', [id]);
    if (!d.rowCount) throw notFound('Serviço não encontrado.');
    await audit(db, req, 'service.delete', 'service', id);
    return { deleted: true };
  });
  res.json(out);
}));

// Categorias -----------------------------------------------------------------------------
r.get('/categories/all', ah(async (req, res) => {
  res.json(await tx(req, (db) => db.many('SELECT * FROM service_categories ORDER BY sort, name')));
}));

r.post('/categories', manage, ah(async (req, res) => {
  const { name } = z.object({ name: v.name }).parse(req.body);
  const row = await tx(req, (db) => db.one(
    'INSERT INTO service_categories (tenant_id, name) VALUES ($1,$2) RETURNING *', [req.auth.tenantId, name],
  ));
  res.status(201).json(row);
}));

r.put('/categories/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const { name } = z.object({ name: v.name }).parse(req.body);
  const row = await tx(req, (db) => db.one('UPDATE service_categories SET name=$2 WHERE id=$1 RETURNING *', [id, name]));
  if (!row) throw notFound();
  res.json(row);
}));

r.delete('/categories/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  await tx(req, (db) => db.query('DELETE FROM service_categories WHERE id=$1', [id]));
  res.json({ ok: true });
}));

export default r;
