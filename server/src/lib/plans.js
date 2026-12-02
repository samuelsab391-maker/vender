import { forbidden } from './errors.js';

export const FEATURE_LABELS = {
  staff: 'Múltiplos profissionais',
  reports: 'Relatórios',
  notifications: 'Notificações (WhatsApp)',
  finance: 'Financeiro',
  advanced: 'Recursos avançados (auditoria, exportações)',
  custom_permissions: 'Permissões personalizadas',
  recurring: 'Agendamentos recorrentes',
};

export const LIMIT_LABELS = {
  max_staff: 'Profissionais',
  max_users: 'Usuários',
  max_services: 'Serviços',
  max_clients: 'Clientes',
  max_appointments_month: 'Agendamentos por mês',
};

/** Carrega o plano vigente da empresa (dentro do contexto do tenant). */
export async function loadPlan(db, tenantId) {
  const row = await db.one(
    `SELECT p.code, p.name, p.features, p.limits FROM tenants t JOIN plans p ON p.id = t.plan_id WHERE t.id = $1`,
    [tenantId],
  );
  return row ?? { code: 'none', name: 'Sem plano', features: {}, limits: {} };
}

export function assertFeature(plan, feature) {
  if (!plan.features?.[feature]) {
    throw forbidden(`O recurso "${FEATURE_LABELS[feature] ?? feature}" não está incluído no plano ${plan.name}. Faça upgrade para utilizá-lo.`);
  }
}

const LIMIT_QUERIES = {
  max_staff: `SELECT count(*) FROM staff WHERE active`,
  max_users: `SELECT count(*) FROM users WHERE active`,
  max_services: `SELECT count(*) FROM services`,
  max_clients: `SELECT count(*) FROM clients`,
  max_appointments_month: `SELECT count(*) FROM appointments WHERE created_at >= date_trunc('month', now())`,
};

/** Garante que adicionar `adding` itens não ultrapassa o limite do plano. */
export async function assertLimit(db, plan, limit, adding = 1) {
  const max = plan.limits?.[limit];
  if (max == null) return;
  const current = await db.val(LIMIT_QUERIES[limit]);
  if (current + adding > max) {
    throw forbidden(`Limite do plano ${plan.name} atingido: ${LIMIT_LABELS[limit]} (máximo ${max}). Faça upgrade para continuar.`);
  }
}
