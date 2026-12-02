import { config } from '../config.js';
import { withSystem, withTenant } from '../db.js';
import { forbidden, unauthorized, HttpError } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/security.js';
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from '../lib/permissions.js';
import { assertFeature, loadPlan } from '../lib/plans.js';

export const COOKIES = { user: 'af_session', master: 'af_master', client: 'af_client' };

function cookieOpts(expires) {
  return { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/', expires };
}

/** Cria sessão no servidor (revogável) e define o cookie httpOnly. */
export async function createSession(req, res, { kind, subjectId, tenantId = null }) {
  const token = randomToken();
  const expires = new Date(Date.now() + config.sessionDays * 864e5);
  await withSystem((db) => db.query(
    `INSERT INTO sessions (token_hash, kind, subject_id, tenant_id, ip, user_agent, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [sha256(token), kind, subjectId, tenantId, req.ip, String(req.get('user-agent') || '').slice(0, 300), expires],
  ));
  res.cookie(COOKIES[kind], token, cookieOpts(expires));
}

export async function destroySession(req, res, kind) {
  const token = req.cookies?.[COOKIES[kind]];
  if (token) await withSystem((db) => db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]));
  res.clearCookie(COOKIES[kind], { path: '/' });
}

async function findSession(db, token, kind) {
  if (!token) return null;
  return db.one(
    `SELECT * FROM sessions WHERE token_hash = $1 AND kind = $2 AND expires_at > now()`,
    [sha256(token), kind],
  );
}

/** Usuário de empresa autenticado. Carrega perfil, permissões e status da empresa. */
export async function requireUser(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIES.user];
    const auth = await withSystem(async (db) => {
      const s = await findSession(db, token, 'user');
      if (!s) return null;
      const u = await db.one(
        `SELECT u.id, u.name, u.email, u.role, u.staff_id, u.active, u.tenant_id,
                t.status AS tenant_status, t.slug, t.name AS tenant_name
           FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`,
        [s.subject_id],
      );
      if (!u || !u.active) return null;
      if (u.tenant_status !== 'active') {
        throw new HttpError(423, 'O acesso desta empresa está bloqueado. Entre em contato com o suporte da plataforma.');
      }
      let permissions = ALL_PERMISSIONS;
      if (u.role !== 'owner') {
        const rp = await db.one('SELECT permissions FROM role_permissions WHERE tenant_id=$1 AND role=$2', [u.tenant_id, u.role]);
        permissions = rp?.permissions ?? DEFAULT_ROLE_PERMISSIONS[u.role];
      }
      return {
        kind: 'user', subjectId: u.id, tenantId: u.tenant_id, name: u.name, email: u.email,
        role: u.role, staffId: u.staff_id, permissions: new Set(permissions), tenantSlug: u.slug,
      };
    });
    if (!auth) throw unauthorized();
    req.auth = auth;
    next();
  } catch (e) { next(e); }
}

export const requirePerm = (...perms) => (req, _res, next) => {
  const ok = perms.every((p) => req.auth?.permissions?.has(p));
  next(ok ? undefined : forbidden());
};

export const requireAnyPerm = (...perms) => (req, _res, next) => {
  const ok = perms.some((p) => req.auth?.permissions?.has(p));
  next(ok ? undefined : forbidden());
};

/** Bloqueia rotas cujo recurso não faz parte do plano contratado (validação no servidor). */
export const requireFeature = (feature) => async (req, _res, next) => {
  try {
    const plan = await withTenant(req.auth.tenantId, (db) => loadPlan(db, req.auth.tenantId));
    assertFeature(plan, feature);
    next();
  } catch (e) { next(e); }
};

export async function requireMaster(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIES.master];
    const auth = await withSystem(async (db) => {
      const s = await findSession(db, token, 'master');
      if (!s) return null;
      const a = await db.one('SELECT id, name, email, active FROM platform_admins WHERE id=$1', [s.subject_id]);
      if (!a?.active) return null;
      return { kind: 'master', subjectId: a.id, name: a.name, email: a.email };
    });
    if (!auth) throw unauthorized();
    req.auth = auth;
    next();
  } catch (e) { next(e); }
}

/** Sessão opcional de cliente final (cadastro opcional na página pública). */
export async function loadClient(req, tenantId) {
  const token = req.cookies?.[COOKIES.client];
  if (!token) return null;
  return withSystem(async (db) => {
    const s = await findSession(db, token, 'client');
    if (!s || s.tenant_id !== tenantId) return null;
    return db.one('SELECT id, name, phone, email FROM clients WHERE id=$1 AND tenant_id=$2', [s.subject_id, tenantId]);
  });
}

/** Proteção CSRF complementar ao SameSite: exige cabeçalho customizado em requisições que alteram dados. */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path.startsWith('/webhooks/')) return next();
  if (req.get('x-requested-with') !== 'fetch') {
    return res.status(403).json({ error: 'Requisição bloqueada (CSRF).' });
  }
  next();
}
