-- Acesso gratuito: um único plano com todos os recursos liberados e sem período de avaliação.
INSERT INTO plans (code, name, description, price_cents, features, limits, trial_days, active, public, sort)
VALUES ('free', 'Gratuito', 'Acesso completo e gratuito a todos os recursos.', 0,
  '{"staff":true,"reports":true,"notifications":true,"finance":true,"advanced":true,"custom_permissions":true,"recurring":true}',
  '{"max_staff":100000,"max_users":100000,"max_services":100000,"max_clients":10000000,"max_appointments_month":10000000}',
  0, true, true, 0)
ON CONFLICT (code) DO UPDATE SET
  features = EXCLUDED.features, limits = EXCLUDED.limits, price_cents = 0, trial_days = 0, active = true, public = true;

-- Empresas existentes passam para o acesso gratuito
UPDATE tenants SET plan_id = (SELECT id FROM plans WHERE code = 'free');
UPDATE subscriptions SET plan_id = (SELECT id FROM plans WHERE code = 'free'), status = 'active',
  price_cents = 0, trial_ends_at = NULL, current_period_end = NULL
WHERE status <> 'canceled';

-- Planos pagos ficam desativados (preservados apenas como histórico)
UPDATE plans SET active = false, public = false WHERE code <> 'free';
