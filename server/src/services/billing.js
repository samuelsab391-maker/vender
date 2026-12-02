// Cobrança recorrente das assinaturas da plataforma.
// Adaptador Stripe (API REST oficial) ativado somente quando STRIPE_SECRET_KEY está definido.
// Sem gateway, as assinaturas são geridas manualmente pelo painel master (registro de pagamentos).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { withSystem } from '../db.js';
import { audit } from '../lib/audit.js';

export const gatewayEnabled = () => Boolean(config.stripe.secretKey);

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === 'object') form(v, key, out);
    else if (v !== undefined && v !== null) out.append(key, String(v));
  }
  return out;
}

async function stripe(path, body) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.stripe.secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message || `Stripe HTTP ${res.status}`);
  return json;
}

/** Cria sessão de checkout de assinatura e devolve a URL hospedada pela Stripe. */
export async function createCheckout({ tenant, plan, email }) {
  const session = await stripe('checkout/sessions', {
    mode: 'subscription',
    customer_email: email,
    client_reference_id: tenant.id,
    success_url: `${config.appUrl}/app/assinatura?status=sucesso`,
    cancel_url: `${config.appUrl}/app/assinatura?status=cancelado`,
    metadata: { tenant_id: tenant.id, plan_id: plan.id },
    subscription_data: { metadata: { tenant_id: tenant.id, plan_id: plan.id } },
    line_items: {
      0: {
        quantity: 1,
        price_data: {
          currency: 'brl',
          unit_amount: plan.price_cents,
          recurring: { interval: plan.interval },
          product_data: { name: `${config.platformName} — Plano ${plan.name}` },
        },
      },
    },
  });
  return session.url;
}

/** Verificação oficial da assinatura do webhook (cabeçalho Stripe-Signature, HMAC-SHA256). */
export function verifyStripeSignature(rawBody, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const sigs = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

export async function handleStripeEvent(event) {
  const obj = event.data?.object ?? {};
  // Compatível com versões antigas e novas da API (invoice.parent.subscription_details).
  const subDetails = obj.parent?.subscription_details ?? obj.subscription_details;
  const tenantId = obj.metadata?.tenant_id ?? subDetails?.metadata?.tenant_id ?? obj.lines?.data?.[0]?.metadata?.tenant_id;
  const invoiceSubId = typeof obj.subscription === 'string' ? obj.subscription : subDetails?.subscription;
  if (!tenantId) return;
  await withSystem(async (db) => {
    const ctx = { auth: { kind: 'system', tenantId } };
    if (event.type === 'checkout.session.completed') {
      const planId = obj.metadata.plan_id;
      const plan = await db.one('SELECT * FROM plans WHERE id=$1', [planId]);
      if (!plan) return;
      await db.query(`UPDATE subscriptions SET status='canceled', canceled_at=now() WHERE tenant_id=$1 AND status <> 'canceled'`, [tenantId]);
      await db.query(
        `INSERT INTO subscriptions (tenant_id, plan_id, status, price_cents, gateway, gateway_customer_id, gateway_subscription_id, current_period_end)
         VALUES ($1,$2,'active',$3,'stripe',$4,$5, now() + interval '1 month')`,
        [tenantId, plan.id, plan.price_cents, obj.customer, obj.subscription],
      );
      await db.query('UPDATE tenants SET plan_id=$2 WHERE id=$1', [tenantId, plan.id]);
      await audit(db, ctx, 'billing.checkout_completed', 'subscription', obj.subscription, { plan: plan.code });
    } else if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
      const paid = event.type === 'invoice.paid';
      const sub = await db.one(`SELECT id FROM subscriptions WHERE gateway_subscription_id=$1`, [invoiceSubId]);
      await db.query(
        `INSERT INTO subscription_payments (tenant_id, subscription_id, amount_cents, status, method, reference, paid_at)
         VALUES ($1,$2,$3,$4,'stripe',$5,$6)`,
        [tenantId, sub?.id ?? null, obj.amount_paid ?? obj.amount_due ?? 0, paid ? 'paid' : 'failed', obj.id, paid ? new Date() : null],
      );
      if (sub) {
        const periodEnd = obj.lines?.data?.[0]?.period?.end;
        await db.query(
          `UPDATE subscriptions SET status=$2, current_period_end=COALESCE(to_timestamp($3), current_period_end) WHERE id=$1`,
          [sub.id, paid ? 'active' : 'past_due', periodEnd ?? null],
        );
      }
    } else if (event.type === 'customer.subscription.deleted') {
      await db.query(`UPDATE subscriptions SET status='canceled', canceled_at=now() WHERE gateway_subscription_id=$1`, [obj.id]);
      await audit(db, ctx, 'billing.subscription_canceled', 'subscription', obj.id);
    }
  });
}
