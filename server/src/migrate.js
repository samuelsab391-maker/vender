// Aplica migrações SQL em ordem, uma única vez cada, usando o papel dono do banco.
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { config } from './config.js';

const url = config.databaseUrlOwner;
if (!url) throw new Error('DATABASE_URL_OWNER é necessária para migrar.');

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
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
  console.log('Migrações concluídas.');
} finally {
  await client.end();
}
