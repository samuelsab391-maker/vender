import { Router } from 'express';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { assertLimit, loadPlan } from '../../lib/plans.js';
import * as v from '../../lib/validators.js';
import { requirePerm } from '../../middleware/auth.js';
import { APPOINTMENT_SELECT } from '../../services/appointments.js';

const r = Router();
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);

const STATS = `
  (SELECT count(*) FROM appointments a WHERE a.client_id=c.id AND a.status='completed')::int AS completed_count,
  (SELECT count(*) FROM appointments a WHERE a.client_id=c.id)::int AS appointments_count,
  (SELECT COALESCE(sum(p.amount_cents),0) FROM payments p WHERE p.client_id=c.id AND p.status='paid')::int AS total_spent_cents,
  (SELECT max(a.starts_at) FROM appointments a WHERE a.client_id=c.id AND a.status='completed') AS last_visit,
  (SELECT min(a.starts_at) FROM appointments a WHERE a.client_id=c.id AND a.status IN ('scheduled','confirmed') AND a.starts_at > now()) AS next_visit`;

r.get('/', requirePerm('clients.view'), ah(async (req, res) => {
  const q = z.object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'inactive', 'vip', 'blocked']).optional(),
    birthdayMonth: z.coerce.number().int().min(1).max(12).optional(),
    sort: z.enum(['name', 'recent', 'spent', 'last_visit']).default('name'),
    page: z.coerce.number().optional(), pageSize: z.coerce.number().optional(),
  }).parse(req.query);
  const { pageSize, offset, page } = v.paginate(q);
  const params = [];
  const where = [];
  if (q.search) {
    params.push(`%${q.search.toLowerCase()}%`, `%${q.search.replace(/\D/g, '') || '§'}%`);
    where.push(`(lower(c.name) LIKE $1 OR c.email::text LIKE $1 OR c.phone LIKE $2)`);
  }
  if (q.status) { params.push(q.status); where.push(`c.status = $${params.length}`); }
  if (q.birthdayMonth) { params.push(q.birthdayMonth); where.push(`extract(month from c.birth_date) = $${params.length}`); }
  const order = {
    name: 'c.name', recent: 'c.created_at DESC', spent: 'total_spent_cents DESC', last_visit: 'last_visit DESC NULLS LAST',
  }[q.sort];
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const out = await tx(req, async (db) => {
    const total = await db.val(`SELECT count(*) FROM clients c ${W}`, params);
    const rows = await db.many(
      `SELECT c.id, c.name, c.phone, c.email, c.birth_date, c.status, c.created_at, ${STATS}
         FROM clients c ${W} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${offset}`, params,
    );
    return { total, page, pageSize, rows };
  });
  res.json(out);
}));

r.get('/:id', requirePerm('clients.view'), ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const out = await tx(req, async (db) => {
    const c = await db.one(`SELECT c.*, (c.password_hash IS NOT NULL) AS has_account, ${STATS} FROM clients c WHERE c.id=$1`, [id]);
    if (!c) throw notFound('Cliente não encontrado.');
    delete c.password_hash;
    const history = await db.many(`${APPOINTMENT_SELECT} WHERE a.client_id=$1 ORDER BY a.starts_at DESC LIMIT 200`, [id]);
    const services = await db.many(
      `SELECT s.name, count(*)::int AS times FROM appointments a JOIN services s ON s.id=a.service_id
        WHERE a.client_id=$1 AND a.status='completed' GROUP BY s.name ORDER BY times DESC`, [id],
    );
    return { ...c, history, services };
  });
  res.json(out);
}));

const clientSchema = z.object({
  name: v.name,
  phone: v.phone,
  email: v.email.optional().nullable().or(z.literal('').transform(() => null)),
  birth_date: v.date.optional().nullable().or(z.literal('').transform(() => null)),
  notes: v.optText(2000),
  status: z.enum(['active', 'inactive', 'vip', 'blocked']).default('active'),
  whatsapp_opt_in: z.boolean().default(true),
});

r.post('/', requirePerm('clients.manage'), ah(async (req, res) => {
  const d = clientSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    await assertLimit(db, await loadPlan(db, req.auth.tenantId), 'max_clients');
    const c = await db.one(
      `INSERT INTO clients (tenant_id, name, phone, email, birth_date, notes, status, whatsapp_opt_in)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, name, phone, email, birth_date, notes, status, whatsapp_opt_in`,
      [req.auth.tenantId, d.name, d.phone, d.email ?? null, d.birth_date ?? null, d.notes, d.status, d.whatsapp_opt_in],
    );
    await audit(db, req, 'client.create', 'client', c.id);
    return c;
  });
  res.status(201).json(row);
}));

r.put('/:id', requirePerm('clients.manage'), ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = clientSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    const c = await db.one(
      `UPDATE clients SET name=$2, phone=$3, email=$4, birth_date=$5, notes=$6, status=$7, whatsapp_opt_in=$8
        WHERE id=$1 RETURNING id, name, phone, email, birth_date, notes, status, whatsapp_opt_in`,
      [id, d.name, d.phone, d.email ?? null, d.birth_date ?? null, d.notes, d.status, d.whatsapp_opt_in],
    );
    if (!c) throw notFound('Cliente não encontrado.');
    await audit(db, req, 'client.update', 'client', id);
    return c;
  });
  res.json(row);
}));

r.delete('/:id', requirePerm('clients.manage'), ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const out = await tx(req, async (db) => {
    const has = await db.one('SELECT 1 FROM appointments WHERE client_id=$1 LIMIT 1', [id]);
    if (has) {
      // Preserva histórico financeiro/agenda: inativa em vez de excluir.
      await db.query(`UPDATE clients SET status='inactive' WHERE id=$1`, [id]);
      await audit(db, req, 'client.deactivate', 'client', id);
      return { deleted: false, deactivated: true };
    }
    const del = await db.query('DELETE FROM clients WHERE id=$1', [id]);
    if (!del.rowCount) throw notFound('Cliente não encontrado.');
    await audit(db, req, 'client.delete', 'client', id);
    return { deleted: true };
  });
  res.json(out);
}));

export default r;
