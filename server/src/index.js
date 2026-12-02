import { config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';
import { runReminderJob } from './services/notifications.js';
import { withSystem } from './db.js';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[${config.platformName}] API ouvindo em http://localhost:${config.port} (${config.env})`);
});

// Tarefas periódicas: lembretes de WhatsApp e limpeza de sessões/tokens expirados.
const jobs = [
  setInterval(() => runReminderJob().catch((e) => console.error('[job:lembretes]', e)), 5 * 60 * 1000),
  setInterval(() => withSystem(async (db) => {
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query(`DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'`);
  }).catch((e) => console.error('[job:limpeza]', e)), 60 * 60 * 1000),
];

function shutdown() {
  console.log('Encerrando...');
  jobs.forEach(clearInterval);
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
