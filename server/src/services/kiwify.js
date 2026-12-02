// Integração de vendas com a Kiwify (webhooks oficiais).
// Documentação: https://docs.kiwify.com.br/api-reference/webhooks/receiving
// - A assinatura chega no parâmetro de URL `signature`: HMAC-SHA1 (hex) do corpo BRUTO, com o token do webhook.
// - Eventos usados: order_approved (paid), order_refunded (refunded), chargeback (chargedback).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { withSystem } from '../db.js';
import { audit } from '../lib/audit.js';

export const purchaseRequired = () => !config.openSignup;

export function verifyKiwifySignature(rawBody, signature, token) {
  if (!token || typeof signature !== 'string' || !/^[0-9a-f]{40}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha1', token).update(rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature.toLowerCase()));
}

/** Busca um campo ignorando maiúsculas/minúsculas nas chaves (Customer/customer, email/Email). */
function pick(obj, ...path) {
  let cur = obj;
  for (const key of path) {
    if (!cur || typeof cur !== 'object') return undefined;
    const k = Object.keys(cur).find((x) => x.toLowerCase() === key.toLowerCase());
    cur = k ? cur[k] : undefined;
  }
  return cur;
}

const EVENT_STATUS = { order_approved: 'paid', order_refunded: 'refunded', chargeback: 'chargedback' };

/** Processa um evento já autenticado. Retorna o que foi feito (para log/resposta). */
export async function handleKiwifyEvent(payload, ip) {
  const event = String(payload.webhook_event_type ?? '');
  const orderId = String(payload.order_id ?? '');
  if (!orderId) return { ignored: 'sem order_id' };

  const status = EVENT_STATUS[event];
  return withSystem(async (db) => {
    await db.query('INSERT INTO purchase_events (order_id, event, raw) VALUES ($1,$2,$3)', [orderId, event || 'desconhecido', payload]);
    if (!status) return { ignored: event || 'evento sem tipo' };

    const emailRaw = pick(payload, 'Customer', 'email');
    const email = typeof emailRaw === 'string' && emailRaw.includes('@') ? emailRaw.trim().toLowerCase() : null;
    const name = pick(payload, 'Customer', 'full_name') ?? pick(payload, 'Customer', 'name') ?? null;
    const product = pick(payload, 'Product', 'product_name') ?? pick(payload, 'Product', 'name') ?? null;

    const row = await db.one(
      `INSERT INTO purchases (order_id, status, email, customer_name, product_name, raw)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (provider, order_id) DO UPDATE SET
         status = EXCLUDED.status,
         email = COALESCE(EXCLUDED.email, purchases.email),
         customer_name = COALESCE(EXCLUDED.customer_name, purchases.customer_name),
         product_name = COALESCE(EXCLUDED.product_name, purchases.product_name),
         raw = EXCLUDED.raw
       RETURNING *`,
      [orderId, status, email, name, product, payload],
    );
    const ctx = { ip, auth: { kind: 'system', tenantId: row.tenant_id } };

    // Reembolso ou chargeback: bloqueia a empresa criada com esta compra
    if (status !== 'paid' && row.tenant_id) {
      const reason = status === 'refunded' ? 'Compra reembolsada na Kiwify' : 'Chargeback da compra na Kiwify';
      const blocked = await db.one(
        `UPDATE tenants SET status='blocked', blocked_reason=$2 WHERE id=$1 AND status='active' RETURNING id`, [row.tenant_id, reason]);
      if (blocked) {
        await db.query('DELETE FROM sessions WHERE tenant_id=$1', [row.tenant_id]);
        await audit(db, ctx, 'billing.purchase_revoked', 'tenant', row.tenant_id, { tenantId: row.tenant_id, orderId, status });
      }
      return { status, blocked: Boolean(blocked) };
    }
    await audit(db, ctx, `billing.purchase_${status}`, 'purchase', row.id, { orderId, email });
    return { status, email: Boolean(email) };
  });
}

/**
 * Reserva uma compra aprovada e ainda não utilizada para o e-mail informado (dentro da transação do cadastro).
 * Retorna a compra ou null.
 */
export async function claimPurchase(db, email) {
  return db.one(
    `SELECT * FROM purchases WHERE email=$1 AND status='paid' AND tenant_id IS NULL
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`, [email]);
}
