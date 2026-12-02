// Aplica migrações SQL em ordem (uma vez cada) com o papel dono do banco.
// Também prepara o papel da aplicação (agenda_app) e, opcionalmente, o primeiro administrador master.
// Executado automaticamente no build da Vercel (npm run vercel-build).
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { APP_ROLE, config, DB_SCHEMA } from './config.js';

const url = config.databaseUrlOwner;
if (!url) throw new Error('Configure DATABASE_URL_OWNER (ou DATABASE_URL_UNPOOLED / DATABASE_URL) para migrar.');

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  // Papel da aplicação: sem BYPASSRLS, portanto sujeito às políticas de isolamento.
  const exists = (await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [APP_ROLE])).rowCount;
  if (!exists) {
    if (config.appDbPassword) {
      await client.query(`CREATE ROLE ${APP_ROLE} LOGIN PASSWORD ${client.escapeLiteral(config.appDbPassword)}`);
      console.log(`Papel ${APP_ROLE} criado.`);
    } else {
      await client.query(`CREATE ROLE ${APP_ROLE} NOLOGIN`);
      console.warn(`Papel ${APP_ROLE} criado sem login — defina APP_DB_PASSWORD para a aplicação usá-lo.`);
    }
  } else if (config.appDbPassword) {
    await client.query(`ALTER ROLE ${APP_ROLE} LOGIN PASSWORD ${client.escapeLiteral(config.appDbPassword)}`);
  }
  // Em alguns provedores (ex.: Neon) o dono precisa pertencer ao papel para conceder privilégios
  await client.query(`GRANT ${APP_ROLE} TO current_user`).catch(() => {});

  await client.query(`CREATE SCHEMA IF NOT EXISTS ${DB_SCHEMA}`);
  await client.query(`SET search_path TO ${DB_SCHEMA}, public`);
  console.log(`Schema: ${DB_SCHEMA}`);
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = (await fs.readdir(config.migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = await fs.readFile(path.join(config.migrationsDir, f), 'utf8');
    process.stdout.write(`Aplicando ${f}... `);
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      await client.query('COMMIT');
      console.log('ok');
    } catch (e) {
      await client.query('ROLLBACK');
      console.log('falhou');
      throw e;
    }
  }

  // Privilégios do papel da aplicação (idempotente)
  await client.query(`GRANT USAGE ON SCHEMA ${DB_SCHEMA}, public TO ${APP_ROLE}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${DB_SCHEMA} TO ${APP_ROLE}`);
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${DB_SCHEMA} TO ${APP_ROLE}`);
  await client.query(`REVOKE UPDATE, DELETE ON audit_logs FROM ${APP_ROLE}`); // auditoria imutável para a aplicação
  await client.query(`REVOKE ALL ON schema_migrations FROM ${APP_ROLE}`);

  // Primeiro administrador master (somente se ainda não houver nenhum)
  const { MASTER_EMAIL, MASTER_PASSWORD, MASTER_NAME } = process.env;
  if (MASTER_EMAIL && MASTER_PASSWORD) {
    await client.query(`SELECT set_config('app.bypass_rls','on',false)`);
    const count = Number((await client.query('SELECT count(*) FROM platform_admins')).rows[0].count);
    if (!count) {
      if (MASTER_PASSWORD.length < 8) throw new Error('MASTER_PASSWORD deve ter pelo menos 8 caracteres.');
      await client.query('INSERT INTO platform_admins (name, email, password_hash) VALUES ($1,$2,$3)',
        [MASTER_NAME || 'Administrador', MASTER_EMAIL.toLowerCase().trim(), await bcrypt.hash(MASTER_PASSWORD, 12)]);
      console.log(`Administrador master criado: ${MASTER_EMAIL}`);
    }
  }
  console.log('Migrações concluídas.');
} finally {
  await client.end();
}
