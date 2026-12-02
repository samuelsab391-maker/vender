import { config as load } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
load({ path: path.resolve(here, '../../.env'), quiet: true });

export const APP_ROLE = process.env.APP_DB_ROLE || 'agenda_app';
// Schema próprio: o sistema convive com outras tabelas no mesmo banco sem conflito.
export const DB_SCHEMA = process.env.DB_SCHEMA || 'agendaflex';
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(DB_SCHEMA) || !/^[a-z_][a-z0-9_]{0,62}$/.test(APP_ROLE)) {
  throw new Error('DB_SCHEMA/APP_DB_ROLE inválidos (use letras minúsculas, números e _).');
}

/** Troca usuário/senha de uma URL Postgres (usado para derivar a conexão do papel da aplicação). */
function withUser(url, user, password) {
  const u = new URL(url);
  u.username = user;
  u.password = encodeURIComponent(password);
  return u.toString();
}

/**
 * Conexões:
 * - Dono (migrações/backup): DATABASE_URL_OWNER | DATABASE_URL_UNPOOLED (Neon/Vercel) | DATABASE_URL
 * - Aplicação (sujeita a RLS): APP_DATABASE_URL | derivada de DATABASE_URL + APP_DB_PASSWORD | DATABASE_URL
 */
const env = process.env;
const ownerUrl = env.DATABASE_URL_OWNER || env.DATABASE_URL_UNPOOLED || env.DATABASE_URL || '';
const appDbUrl = env.APP_DATABASE_URL
  || (env.APP_DB_PASSWORD && env.DATABASE_URL ? withUser(env.DATABASE_URL, APP_ROLE, env.APP_DB_PASSWORD) : env.DATABASE_URL);
if (!appDbUrl) throw new Error('Configure DATABASE_URL (ou APP_DATABASE_URL).');

const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : null;

export const config = {
  env: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  isVercel: Boolean(env.VERCEL),
  port: Number(env.PORT || 3000),
  databaseUrl: appDbUrl,
  databaseUrlOwner: ownerUrl,
  appDbPassword: env.APP_DB_PASSWORD || '',
  poolMax: Number(env.DB_POOL_MAX || (env.VERCEL ? 3 : 20)),
  appUrl: (env.APP_URL || vercelUrl || 'http://localhost:5173').replace(/\/$/, ''),
  platformName: env.PLATFORM_NAME || 'AgendaFlex',
  encryptionKey: env.APP_ENCRYPTION_KEY || '',
  cronSecret: env.CRON_SECRET || '',
  // Vendas: com OPEN_SIGNUP=true qualquer pessoa cria conta; caso contrário, só quem comprou na Kiwify.
  openSignup: env.OPEN_SIGNUP === 'true',
  kiwifyToken: env.KIWIFY_WEBHOOK_TOKEN || '',
  checkoutUrl: env.CHECKOUT_URL || '',
  smtp: {
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.SMTP_FROM || 'no-reply@localhost',
  },
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY || '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
  },
  whatsappGraphVersion: env.WHATSAPP_GRAPH_VERSION || 'v21.0',
  sessionDays: 14,
  webDist: path.resolve(here, '../../web/dist'),
  migrationsDir: path.resolve(here, '../../db/migrations'),
};

if (config.isProd && !/^[0-9a-f]{64}$/i.test(config.encryptionKey)) {
  throw new Error('APP_ENCRYPTION_KEY deve conter 32 bytes em hexadecimal em produção (gere com: openssl rand -hex 32).');
}
