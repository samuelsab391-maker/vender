import pg from 'pg';
import { config } from './config.js';

// DATE (sem fuso) volta como string 'YYYY-MM-DD', evitando deslocamentos de fuso horário.
pg.types.setTypeParser(1082, (v) => v);
// bigint/count -> number
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30_000,
});

pool.on('error', (err) => console.error('[db] erro no pool', err));

/**
 * Executa `fn` numa transação com o contexto de uma empresa.
 * As políticas RLS do PostgreSQL garantem que somente linhas com esse tenant_id
 * sejam lidas ou gravadas — mesmo que uma consulta esqueça o filtro.
 */
export async function withTenant(tenantId, fn) {
  if (!tenantId) throw new Error('withTenant: tenantId obrigatório');
  return run(fn, [['app.tenant_id', tenantId]]);
}

/** Contexto de sistema (painel master, login, páginas públicas por slug). Use com parcimônia. */
export async function withSystem(fn) {
  return run(fn, [['app.bypass_rls', 'on']]);
}

async function run(fn, settings) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [k, v] of settings) {
      await client.query('SELECT set_config($1, $2, true)', [k, v]);
    }
    const db = wrap(client);
    const result = await fn(db);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* conexão já falhou */ }
    throw err;
  } finally {
    client.release();
  }
}

function wrap(client) {
  return {
    raw: client,
    query: (text, params) => client.query(text, params),
    async many(text, params) { return (await client.query(text, params)).rows; },
    async one(text, params) { return (await client.query(text, params)).rows[0] ?? null; },
    async val(text, params) {
      const r = (await client.query(text, params)).rows[0];
      return r ? Object.values(r)[0] : null;
    },
  };
}
