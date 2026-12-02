// Cria (ou redefine a senha de) um administrador master da plataforma.
// Uso: npm run seed:master -- --email admin@seudominio.com --name "Seu Nome" --password "SenhaForte123"
import { parseArgs } from 'node:util';
import { pool, withSystem } from './db.js';
import { hashPassword } from './lib/security.js';
import * as v from './lib/validators.js';

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' }, password: { type: 'string' } } });
try {
  const email = v.email.parse(values.email);
  const password = v.password.parse(values.password);
  const name = v.name.parse(values.name ?? 'Administrador');
  const hash = await hashPassword(password);
  await withSystem((db) => db.query(
    `INSERT INTO platform_admins (name, email, password_hash) VALUES ($1,$2,$3)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, name = EXCLUDED.name, active = true`,
    [name, email, hash],
  ));
  console.log(`Administrador master pronto: ${email}`);
} catch (e) {
  console.error('Falha:', e.issues?.map((i) => i.message).join('; ') ?? e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
