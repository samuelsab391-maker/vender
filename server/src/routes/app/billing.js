import { Router } from 'express';
import { z } from 'zod';
import { withSystem, withTenant } from '../../db.js';
import { ah, badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { FEATURE_LABELS, LIMIT_LABELS } from '../../lib/plans.js';
import { requirePerm } from '../../middleware/auth.js';
import { createCheckout, gatewayEnabled } from '../../services/billing.js';

const r = Router();

r.get('/', ah(async (req, res) => {
  const out = await withTenant(req.auth.tenantId, async (db) => {
    const subscription = await db.one(
      `SELECT s.*, p.name AS plan_name, p.code AS plan_code FROM subscriptions s JOIN plans p ON p.id=s.plan_id
        ORDER BY (s.status <> 'canceled') DESC, s.created_at DESC LIMIT 1`);
    const payments = await db.many('SELECT * FROM subscription_payments ORDER BY created_at DESC LIMIT 24');
    const usage = await db.one(`SELECT
      (SELECT count(*) FROM staff WHERE active)::int AS max_staff,
      (SELECT count(*) FROM users WHERE active)::int AS max_users,
      (SELECT count(*) FROM services)::int AS max_services,
      (SELECT count(*) FROM clients)::int AS max_clients,
      (SELECT count(*) FROM appointments WHERE created_at >= date_trunc('month', now()))::int AS max_appointments_month`);
    return { subscription, payments, usage };
  });
  const plans = await withSystem((db) => db.many(
    'SELECT id, code, name, description, price_cents, interval, features, limits FROM plans WHERE active AND public ORDER BY sort'));
  res.json({ ...out, plans, gateway: gatewayEnabled(), featureLabels: FEATURE_LABELS, limitLabels: LIMIT_LABELS });
}));

r.post('/checkout', requirePerm('billing.manage'), ah(async (req, res) => {
  const { planCode } = z.object({ planCode: z.string() }).parse(req.body);
  if (!gatewayEnabled()) {
    throw badRequest('O pagamento online ainda não está habilitado na plataforma. Entre em contato com o suporte para alterar seu plano.');
  }
  const plan = await withSystem((db) => db.one('SELECT * FROM plans WHERE code=$1 AND active AND public', [planCode]));
  if (!plan) throw badRequest('Plano inválido.');
  const tenant = { id: req.auth.tenantId };
  const url = await createCheckout({ tenant, plan, email: req.auth.email });
  await withTenant(req.auth.tenantId, (db) => audit(db, req, 'billing.checkout_started', 'plan', plan.code));
  res.json({ url });
}));

export default r;
