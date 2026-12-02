import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { rlsEnforced, withSystem } from './db.js';
import { ah, errorHandler, notFound } from './lib/errors.js';
import * as v from './lib/validators.js';
import { csrfGuard, requireUser } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import masterRoutes from './routes/master.js';
import appointments from './routes/app/appointments.js';
import clients from './routes/app/clients.js';
import services from './routes/app/services.js';
import staff from './routes/app/staff.js';
import company from './routes/app/company.js';
import dashboard from './routes/app/dashboard.js';
import finance from './routes/app/finance.js';
import notifications from './routes/app/notifications.js';
import billing from './routes/app/billing.js';
import { handleStripeEvent, verifyStripeSignature } from './services/billing.js';
import { runReminderJob } from './services/notifications.js';
import { handleKiwifyEvent, purchaseRequired, verifyKiwifySignature } from './services/kiwify.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
  }));
  app.use(cookieParser());

  // Webhook do gateway precisa do corpo bruto para validar a assinatura.
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json', limit: '1mb' }), ah(async (req, res) => {
    const raw = req.body.toString('utf8');
    if (!verifyStripeSignature(raw, req.get('stripe-signature'), config.stripe.webhookSecret)) {
      return res.status(400).json({ error: 'Assinatura inválida.' });
    }
    await handleStripeEvent(JSON.parse(raw));
    res.json({ received: true });
  }));

  // Webhook de vendas da Kiwify (assinatura HMAC-SHA1 do corpo bruto no parâmetro ?signature=)
  app.post('/api/webhooks/kiwify', express.raw({ type: () => true, limit: '1mb' }), ah(async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!verifyKiwifySignature(raw, req.query.signature, config.kiwifyToken)) {
      return res.status(401).json({ error: 'Assinatura inválida.' });
    }
    let payload;
    try { payload = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'JSON inválido.' }); }
    const result = await handleKiwifyEvent(payload, req.ip);
    res.json({ received: true, ...result });
  }));

  const api = Router();
  api.use(express.json({ limit: '200kb' }));
  api.use(csrfGuard);
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  api.get('/health', ah(async (_req, res) => {
    const rls = await rlsEnforced();
    res.json({ ok: true, rls_enforced: rls.enforced, time: new Date().toISOString() });
  }));

  // Tarefas periódicas (Vercel Cron envia "Authorization: Bearer <CRON_SECRET>")
  api.get('/cron/reminders', ah(async (req, res) => {
    if (!config.cronSecret || req.get('authorization') !== `Bearer ${config.cronSecret}`) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }
    const sent = await runReminderJob();
    await withSystem(async (db) => {
      await db.query('DELETE FROM sessions WHERE expires_at < now()');
      await db.query(`DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'`);
    });
    res.json({ ok: true, reminders: sent });
  }));
  api.get('/platform', ah(async (_req, res) => {
    const plans = await withSystem((db) => db.many(
      'SELECT code, name, description, price_cents, interval, features, limits, trial_days FROM plans WHERE active AND public ORDER BY sort'));
    res.json({ name: config.platformName, plans, purchaseRequired: purchaseRequired(), checkoutUrl: config.checkoutUrl || null });
  }));

  api.use('/auth', authRoutes);
  api.use('/public/:slug', publicRoutes);
  api.use('/master', masterRoutes);

  const tenantApi = Router();
  tenantApi.use(requireUser);
  tenantApi.use('/appointments', appointments);
  tenantApi.use('/clients', clients);
  tenantApi.use('/services', services);
  tenantApi.use('/staff', staff);
  tenantApi.use('/company', company);
  tenantApi.use('/finance', finance);
  tenantApi.use('/notifications', notifications);
  tenantApi.use('/billing', billing);
  tenantApi.use('/', dashboard);
  api.use('/app', tenantApi);

  api.use((_req, _res, next) => next(notFound('Rota não encontrada.')));
  app.use('/api', api);

  // Imagens enviadas pelas empresas (IDs aleatórios, servidas com cache longo)
  app.get('/files/:id', ah(async (req, res) => {
    const id = v.uuid.safeParse(req.params.id);
    if (!id.success) throw notFound();
    const f = await withSystem((db) => db.one(
      `SELECT f.mime, f.data FROM files f JOIN tenants t ON t.id=f.tenant_id WHERE f.id=$1 AND t.status <> 'deleted'`, [id.data]));
    if (!f) throw notFound('Arquivo não encontrado.');
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    res.send(f.data);
  }));

  // Frontend compilado (produção) com fallback de SPA
  if (fs.existsSync(config.webDist)) {
    app.use(express.static(config.webDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/|files\/).*/, (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
