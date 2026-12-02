// Integração oficial com WhatsApp Business Platform (Cloud API da Meta).
// Documentação: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages
// Nada é simulado: sem configuração válida as mensagens NÃO são enviadas e o motivo fica registrado.
import { DateTime } from 'luxon';
import { config } from '../config.js';
import { withSystem, withTenant } from '../db.js';
import { decrypt } from '../lib/security.js';

export const EVENTS = {
  confirmation: 'Confirmação de agendamento',
  reminder: 'Lembrete de atendimento',
  cancellation: 'Aviso de cancelamento',
  reschedule: 'Aviso de reagendamento',
  thanks: 'Agradecimento pós-atendimento',
};

export const TEMPLATE_VARS = ['cliente', 'servico', 'profissional', 'data', 'hora', 'empresa', 'link', 'codigo'];

export function render(body, vars) {
  return body.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Monta as variáveis de um agendamento (no fuso da empresa). */
export async function appointmentVars(db, appointmentId) {
  const a = await db.one(
    `SELECT a.id, a.code, a.starts_at, c.name AS client_name, c.phone, c.whatsapp_opt_in,
            s.name AS service_name, st.name AS staff_name, t.name AS tenant_name, t.slug, t.timezone
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       JOIN services s ON s.id = a.service_id
       JOIN staff st ON st.id = a.staff_id
       JOIN tenants t ON t.id = a.tenant_id
      WHERE a.id = $1`, [appointmentId],
  );
  if (!a) return null;
  const local = DateTime.fromJSDate(a.starts_at).setZone(a.timezone).setLocale('pt-BR');
  return {
    phone: a.phone,
    optIn: a.whatsapp_opt_in,
    vars: {
      cliente: a.client_name.split(' ')[0],
      servico: a.service_name,
      profissional: a.staff_name,
      data: local.toFormat('dd/LL/yyyy'),
      hora: local.toFormat('HH:mm'),
      empresa: a.tenant_name,
      link: `${config.appUrl}/empresa/${a.slug}`,
      codigo: a.code,
    },
  };
}

async function callCloudApi({ phoneNumberId, token, payload }) {
  const url = `https://graph.facebook.com/${config.whatsappGraphVersion}/${encodeURIComponent(phoneNumberId)}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || `HTTP ${res.status}`;
    throw new Error(`WhatsApp Cloud API: ${msg}`);
  }
  return body?.messages?.[0]?.id ?? null;
}

/** Monta o payload: template aprovado (fora da janela de 24h) ou texto livre (dentro da janela). */
export function buildPayload(to, tpl, vars, text) {
  if (tpl.wa_template_name) {
    return {
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: tpl.wa_template_name,
        language: { code: tpl.wa_template_lang || 'pt_BR' },
        components: [{
          type: 'body',
          parameters: ['cliente', 'servico', 'profissional', 'data', 'hora', 'empresa']
            .map((k) => ({ type: 'text', text: String(vars[k]) })),
        }],
      },
    };
  }
  return { messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } };
}

/**
 * Envia a notificação de um evento. Executa fora da transação da requisição;
 * falhas são registradas em `notifications` e nunca derrubam a operação principal.
 */
export async function notify(tenantId, appointmentId, event) {
  try {
    const plan = await withSystem((db) => db.one(
      `SELECT p.features FROM tenants t JOIN plans p ON p.id=t.plan_id WHERE t.id=$1 AND t.status='active'`, [tenantId],
    ));
    if (!plan?.features?.notifications) return { status: 'skipped', reason: 'plan' };

    return await withTenant(tenantId, async (db) => {
      const cfg = await db.one('SELECT * FROM whatsapp_configs WHERE tenant_id=$1', [tenantId]);
      if (!cfg?.enabled || !cfg.phone_number_id || !cfg.access_token_enc) return { status: 'skipped', reason: 'not_configured' };
      const tpl = await db.one('SELECT * FROM message_templates WHERE tenant_id=$1 AND event=$2', [tenantId, event]);
      if (!tpl?.enabled) return { status: 'skipped', reason: 'template_disabled' };
      const info = await appointmentVars(db, appointmentId);
      if (!info) return { status: 'skipped', reason: 'not_found' };
      const text = render(tpl.body, info.vars);

      const log = (status, error, providerId) => db.query(
        `INSERT INTO notifications (tenant_id, appointment_id, event, recipient, body, status, error, provider_message_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [tenantId, appointmentId, event, info.phone, text, status, error, providerId],
      );
      if (!info.optIn) { await log('skipped', 'Cliente optou por não receber mensagens.', null); return { status: 'skipped' }; }
      try {
        const id = await callCloudApi({
          phoneNumberId: cfg.phone_number_id,
          token: decrypt(cfg.access_token_enc),
          payload: buildPayload(info.phone, tpl, info.vars, text),
        });
        await log('sent', null, id);
        return { status: 'sent', id };
      } catch (e) {
        await log('failed', String(e.message).slice(0, 500), null);
        return { status: 'failed', error: e.message };
      }
    });
  } catch (e) {
    console.error('[notify] falha', e);
    return { status: 'failed', error: e.message };
  }
}

/** Dispara sem bloquear a resposta HTTP. */
export const notifyLater = (tenantId, appointmentId, event) => {
  setImmediate(() => { notify(tenantId, appointmentId, event); });
};

/** Job de lembretes: procura atendimentos dentro da janela configurada e ainda não lembrados. */
export async function runReminderJob() {
  const due = await withSystem((db) => db.many(
    `UPDATE appointments a SET reminder_sent_at = now()
       FROM whatsapp_configs w, tenants t, plans p
      WHERE w.tenant_id = a.tenant_id AND t.id = a.tenant_id AND p.id = t.plan_id
        AND w.enabled AND t.status = 'active' AND (p.features->>'notifications')::boolean
        AND a.status IN ('scheduled','confirmed') AND a.reminder_sent_at IS NULL
        AND a.starts_at > now() AND a.starts_at <= now() + make_interval(hours => w.reminder_hours)
      RETURNING a.id, a.tenant_id`,
  ));
  for (const a of due) await notify(a.tenant_id, a.id, 'reminder');
  return due.length;
}

/** Link oficial wa.me (click-to-chat) para envio manual pelo próprio WhatsApp do atendente. */
export function waMeLink(phone, text) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
