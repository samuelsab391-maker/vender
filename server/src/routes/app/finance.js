import { Router } from 'express';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah, badRequest, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import * as v from '../../lib/validators.js';
import { requireFeature, requirePerm } from '../../middleware/auth.js';

const r = Router();
r.use(requireFeature('finance'));
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);
const view = requirePerm('finance.view');
const manage = requirePerm('finance.manage');

export const METHODS = { cash: 'Dinheiro', pix: 'Pix', credit: 'Cartão de crédito', debit: 'Cartão de débito', transfer: 'Transferência', other: 'Outro' };

r.get('/summary', view, ah(async (req, res) => {
  const q = z.object({ from: v.date, to: v.date }).parse(req.query);
  const out = await tx(req, async (db) => {
    const tz = await db.val('SELECT timezone FROM tenants WHERE id=$1', [req.auth.tenantId]);
    const p = [tz, q.from, q.to];
    const paidRange = `(paid_at AT TIME ZONE $1)::date BETWEEN $2 AND $3`;
    const totals = await db.one(`
      SELECT
        COALESCE((SELECT sum(amount_cents) FROM payments WHERE status='paid' AND ${paidRange}),0)::int AS received,
        COALESCE((SELECT sum(amount_cents) FROM payments WHERE status='pending'),0)::int AS pending,
        COALESCE((SELECT sum(amount_cents) FROM expenses WHERE date BETWEEN $2 AND $3),0)::int AS expenses,
        COALESCE((SELECT sum(amount_cents) FROM payments WHERE status='paid' AND (paid_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date),0)::int AS received_today,
        COALESCE((SELECT sum(amount_cents) FROM payments WHERE status='paid'
                   AND date_trunc('month', paid_at AT TIME ZONE $1) = date_trunc('month', now() AT TIME ZONE $1)),0)::int AS received_month`, p);
    // Atendimentos concluídos sem pagamento registrado (a receber)
    const unpaid = await db.one(`
      SELECT count(*)::int AS count, COALESCE(sum(a.price_cents - COALESCE(pp.paid,0)),0)::int AS amount
        FROM appointments a
        LEFT JOIN (SELECT appointment_id, sum(amount_cents) paid FROM payments WHERE status='paid' GROUP BY 1) pp ON pp.appointment_id=a.id
       WHERE a.status='completed' AND a.price_cents > COALESCE(pp.paid,0)`);
    const byMethod = await db.many(`
      SELECT method, sum(amount_cents)::int AS total, count(*)::int AS count FROM payments
       WHERE status='paid' AND ${paidRange} GROUP BY method ORDER BY total DESC`, p);
    const daily = await db.many(`
      WITH days AS (SELECT generate_series($2::date, $3::date, interval '1 day')::date AS d)
      SELECT to_char(d.d,'YYYY-MM-DD') AS date,
        COALESCE((SELECT sum(amount_cents) FROM payments WHERE status='paid' AND (paid_at AT TIME ZONE $1)::date = d.d),0)::int AS income,
        COALESCE((SELECT sum(amount_cents) FROM expenses WHERE date = d.d),0)::int AS expense
      FROM days d ORDER BY d.d`, p);
    const expensesByCategory = await db.many(`
      SELECT category, sum(amount_cents)::int AS total FROM expenses WHERE date BETWEEN $1 AND $2 GROUP BY category ORDER BY total DESC`, [q.from, q.to]);
    return { ...totals, balance: totals.received - totals.expenses, unpaid, byMethod, daily, expensesByCategory };
  });
  res.json(out);
}));

r.get('/payments', view, ah(async (req, res) => {
  const q = z.object({
    from: v.date.optional(), to: v.date.optional(), status: z.enum(['paid', 'pending', 'refunded']).optional(),
  }).parse(req.query);
  const rows = await tx(req, async (db) => {
    const tz = await db.val('SELECT timezone FROM tenants WHERE id=$1', [req.auth.tenantId]);
    return db.many(`
      SELECT p.*, c.name AS client_name, a.code AS appointment_code
        FROM payments p LEFT JOIN clients c ON c.id=p.client_id LEFT JOIN appointments a ON a.id=p.appointment_id
       WHERE ($2::date IS NULL OR (COALESCE(p.paid_at, p.created_at) AT TIME ZONE $1)::date >= $2)
         AND ($3::date IS NULL OR (COALESCE(p.paid_at, p.created_at) AT TIME ZONE $1)::date <= $3)
         AND ($4::text IS NULL OR p.status = $4)
       ORDER BY COALESCE(p.paid_at, p.created_at) DESC LIMIT 500`,
    [tz, q.from ?? null, q.to ?? null, q.status ?? null]);
  });
  res.json(rows);
}));

const paymentSchema = z.object({
  appointment_id: v.uuid.nullable().optional(),
  client_id: v.uuid.nullable().optional(),
  description: z.string().trim().min(2).max(200),
  amount_cents: z.number().int().min(1, 'Informe um valor'),
  method: z.enum(Object.keys(METHODS)),
  status: z.enum(['paid', 'pending', 'refunded']),
  paid_at: z.string().datetime({ offset: true }).nullable().optional(),
  due_date: v.date.nullable().optional(),
});

async function normalizePayment(db, d) {
  let clientId = d.client_id ?? null;
  if (d.appointment_id) {
    const a = await db.one('SELECT client_id FROM appointments WHERE id=$1', [d.appointment_id]);
    if (!a) throw badRequest('Agendamento não encontrado.');
    clientId = a.client_id;
  }
  const paidAt = d.status === 'paid' ? (d.paid_at ?? new Date().toISOString()) : null;
  return { ...d, client_id: clientId, paid_at: paidAt };
}

r.post('/payments', manage, ah(async (req, res) => {
  const row = await tx(req, async (db) => {
    const d = await normalizePayment(db, paymentSchema.parse(req.body));
    const p = await db.one(
      `INSERT INTO payments (tenant_id, appointment_id, client_id, description, amount_cents, method, status, paid_at, due_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [req.auth.tenantId, d.appointment_id ?? null, d.client_id, d.description, d.amount_cents, d.method, d.status, d.paid_at, d.due_date ?? null, req.auth.subjectId],
    );
    await audit(db, req, 'payment.create', 'payment', p.id, { amount: d.amount_cents, status: d.status });
    return p;
  });
  res.status(201).json(row);
}));

r.put('/payments/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const row = await tx(req, async (db) => {
    const d = await normalizePayment(db, paymentSchema.parse(req.body));
    const p = await db.one(
      `UPDATE payments SET appointment_id=$2, client_id=$3, description=$4, amount_cents=$5, method=$6, status=$7, paid_at=$8, due_date=$9
        WHERE id=$1 RETURNING *`,
      [id, d.appointment_id ?? null, d.client_id, d.description, d.amount_cents, d.method, d.status, d.paid_at, d.due_date ?? null],
    );
    if (!p) throw notFound('Pagamento não encontrado.');
    await audit(db, req, 'payment.update', 'payment', id, { amount: d.amount_cents, status: d.status });
    return p;
  });
  res.json(row);
}));

r.delete('/payments/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  await tx(req, async (db) => {
    const p = await db.one('DELETE FROM payments WHERE id=$1 RETURNING amount_cents', [id]);
    if (!p) throw notFound();
    await audit(db, req, 'payment.delete', 'payment', id, { amount: p.amount_cents });
  });
  res.json({ ok: true });
}));

// Despesas ---------------------------------------------------------------------------------
r.get('/expenses', view, ah(async (req, res) => {
  const q = z.object({ from: v.date.optional(), to: v.date.optional() }).parse(req.query);
  res.json(await tx(req, (db) => db.many(
    `SELECT * FROM expenses WHERE ($1::date IS NULL OR date >= $1) AND ($2::date IS NULL OR date <= $2) ORDER BY date DESC LIMIT 500`,
    [q.from ?? null, q.to ?? null],
  )));
}));

const expenseSchema = z.object({
  description: z.string().trim().min(2).max(200),
  category: z.string().trim().min(2).max(60).default('Geral'),
  amount_cents: z.number().int().min(1, 'Informe um valor'),
  date: v.date,
  paid: z.boolean().default(true),
});

r.post('/expenses', manage, ah(async (req, res) => {
  const d = expenseSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    const e = await db.one(
      'INSERT INTO expenses (tenant_id, description, category, amount_cents, date, paid) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [req.auth.tenantId, d.description, d.category, d.amount_cents, d.date, d.paid],
    );
    await audit(db, req, 'expense.create', 'expense', e.id, { amount: d.amount_cents });
    return e;
  });
  res.status(201).json(row);
}));

r.put('/expenses/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = expenseSchema.parse(req.body);
  const row = await tx(req, (db) => db.one(
    'UPDATE expenses SET description=$2, category=$3, amount_cents=$4, date=$5, paid=$6 WHERE id=$1 RETURNING *',
    [id, d.description, d.category, d.amount_cents, d.date, d.paid],
  ));
  if (!row) throw notFound();
  res.json(row);
}));

r.delete('/expenses/:id', manage, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  await tx(req, async (db) => {
    await db.query('DELETE FROM expenses WHERE id=$1', [id]);
    await audit(db, req, 'expense.delete', 'expense', id);
  });
  res.json({ ok: true });
}));

export default r;
