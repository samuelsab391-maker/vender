import { Router } from 'express';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah, badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { decrypt, encrypt } from '../../lib/security.js';
import * as v from '../../lib/validators.js';
import { requireFeature, requirePerm } from '../../middleware/auth.js';
import { buildPayload, EVENTS, TEMPLATE_VARS } from '../../services/notifications.js';
import { config } from '../../config.js';

const r = Router();
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);
const manage = requirePerm('notifications.manage');

// Modelos de mensagem são editáveis em todos os planos (usados também no envio manual via wa.me).
r.get('/', manage, ah(async (req, res) => {
  const out = await tx(req, async (db) => {
    const templates = await db.many('SELECT event, enabled, body, wa_template_name, wa_template_lang FROM message_templates ORDER BY event');
    const cfg = await db.one('SELECT enabled, phone_number_id, reminder_hours, (access_token_enc IS NOT NULL) AS has_token, updated_at FROM whatsapp_configs');
    const log = await db.many(
      `SELECT n.id, n.event, n.recipient, n.status, n.error, n.created_at, c.name AS client_name
         FROM notifications n LEFT JOIN appointments a ON a.id=n.appointment_id LEFT JOIN clients c ON c.id=a.client_id
        ORDER BY n.created_at DESC LIMIT 100`);
    return { templates, whatsapp: cfg ?? { enabled: false, has_token: false, reminder_hours: 24 }, log };
  });
  res.json({ ...out, events: EVENTS, variables: TEMPLATE_VARS });
}));

r.put('/templates/:event', manage, ah(async (req, res) => {
  const event = z.enum(Object.keys(EVENTS)).parse(req.params.event);
  const d = z.object({
    enabled: z.boolean(),
    body: z.string().trim().min(5, 'Mensagem muito curta').max(1000),
    wa_template_name: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Use o nome exato do template aprovado (minúsculas e _)').nullable().optional()
      .or(z.literal('').transform(() => null)),
    wa_template_lang: z.string().regex(/^[a-z]{2}(_[A-Z]{2})?$/).default('pt_BR'),
  }).parse(req.body);
  const row = await tx(req, async (db) => {
    const t = await db.one(
      `INSERT INTO message_templates (tenant_id, event, enabled, body, wa_template_name, wa_template_lang) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, event) DO UPDATE SET enabled=$3, body=$4, wa_template_name=$5, wa_template_lang=$6 RETURNING *`,
      [req.auth.tenantId, event, d.enabled, d.body, d.wa_template_name ?? null, d.wa_template_lang],
    );
    await audit(db, req, 'notification.template', 'template', event);
    return t;
  });
  res.json(row);
}));

// Conexão com a WhatsApp Cloud API (recurso do plano) -----------------------------------
r.put('/whatsapp', manage, requireFeature('notifications'), ah(async (req, res) => {
  const d = z.object({
    enabled: z.boolean(),
    phone_number_id: z.string().trim().regex(/^\d{5,30}$/, 'Phone Number ID inválido (somente números)').nullable().optional(),
    access_token: z.string().trim().min(20).max(1000).optional(),   // enviado apenas quando alterado
    reminder_hours: z.number().int().min(1).max(72).default(24),
  }).parse(req.body);
  await tx(req, async (db) => {
    const prev = await db.one('SELECT access_token_enc FROM whatsapp_configs');
    const tokenEnc = d.access_token ? encrypt(d.access_token) : prev?.access_token_enc ?? null;
    if (d.enabled && (!d.phone_number_id || !tokenEnc)) throw badRequest('Informe o Phone Number ID e o token de acesso para ativar.');
    await db.query(
      `INSERT INTO whatsapp_configs (tenant_id, enabled, phone_number_id, access_token_enc, reminder_hours, updated_at)
       VALUES ($1,$2,$3,$4,$5, now())
       ON CONFLICT (tenant_id) DO UPDATE SET enabled=$2, phone_number_id=$3, access_token_enc=$4, reminder_hours=$5, updated_at=now()`,
      [req.auth.tenantId, d.enabled, d.phone_number_id ?? null, tokenEnc, d.reminder_hours],
    );
    await audit(db, req, 'notification.whatsapp_config', 'whatsapp', null, { enabled: d.enabled });
  });
  res.json({ ok: true });
}));

/** Envio de teste real pela Cloud API — retorna a resposta/erro da Meta sem mascarar nada. */
r.post('/whatsapp/test', manage, requireFeature('notifications'), ah(async (req, res) => {
  const { phone } = z.object({ phone: v.phone }).parse(req.body);
  const cfg = await tx(req, (db) => db.one('SELECT * FROM whatsapp_configs'));
  if (!cfg?.phone_number_id || !cfg.access_token_enc) throw badRequest('Configure a integração antes de testar.');
  const payload = buildPayload(phone, {}, {}, `Mensagem de teste enviada por ${config.platformName}.`);
  const resp = await fetch(`https://graph.facebook.com/${config.whatsappGraphVersion}/${cfg.phone_number_id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decrypt(cfg.access_token_enc)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return res.status(502).json({ error: `A Meta recusou o envio: ${body?.error?.message ?? 'falha de conexão'}` });
  }
  res.json({ ok: true, id: body?.messages?.[0]?.id });
}));

export default r;
