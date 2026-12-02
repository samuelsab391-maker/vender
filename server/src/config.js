import { config as load } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
load({ path: path.resolve(here, '../../.env'), quiet: true });

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  return v;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000),
  databaseUrl: required('DATABASE_URL'),
  databaseUrlOwner: process.env.DATABASE_URL_OWNER,
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  platformName: process.env.PLATFORM_NAME || 'AgendaFlex',
  encryptionKey: process.env.APP_ENCRYPTION_KEY || '',
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM || 'no-reply@localhost',
  },
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  },
  whatsappGraphVersion: process.env.WHATSAPP_GRAPH_VERSION || 'v21.0',
  sessionDays: 14,
  webDist: path.resolve(here, '../../web/dist'),
  migrationsDir: path.resolve(here, '../../db/migrations'),
};

if (config.isProd && !/^[0-9a-f]{64}$/i.test(config.encryptionKey)) {
  throw new Error('APP_ENCRYPTION_KEY deve conter 32 bytes em hexadecimal em produção.');
}
