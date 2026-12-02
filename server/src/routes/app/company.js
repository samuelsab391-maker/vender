import { Router } from 'express';
import express from 'express';
import { z } from 'zod';
import { withSystem, withTenant } from '../../db.js';
import { ah, badRequest, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { assertFeature, assertLimit, loadPlan } from '../../lib/plans.js';
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, ROLE_RANK } from '../../lib/permissions.js';
import { hashPassword } from '../../lib/security.js';
import { brandingSchema, resolveBranding, resolveSettings, settingsSchema } from '../../lib/tenantDefaults.js';
import * as v from '../../lib/validators.js';
import { requirePerm } from '../../middleware/auth.js';

const r = Router();
const tx = (req, fn) => withTenant(req.auth.tenantId, fn);

// Identidade visual ---------------------------------------------------------------------
r.put('/branding', requirePerm('branding.manage'), ah(async (req, res) => {
  const branding = brandingSchema.parse(req.body.branding);
  const name = v.name.parse(req.body.name);
  const row = await tx(req, async (db) => {
    const t = await db.one('UPDATE tenants SET branding=$2, name=$3 WHERE id=$1 RETURNING name, branding',
      [req.auth.tenantId, JSON.stringify(branding), name]);
    await audit(db, req, 'tenant.branding', 'tenant', req.auth.tenantId);
    return t;
  });
  res.json({ name: row.name, branding: resolveBranding(row.branding) });
}));

// Dados e configurações de funcionamento ----------------------------------------------------
const profileSchema = z.object({
  name: v.name,
  legal_name: v.optText(200),
  document: v.optText(30),
  email: v.email.optional().nullable().or(z.literal('').transform(() => null)),
  phone: v.phone.optional().nullable().or(z.literal('').transform(() => null)),
  address: v.optText(300),
  timezone: z.string().refine((tz) => {
    try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
  }, 'Fuso horário inválido'),
});

r.put('/profile', requirePerm('settings.manage'), ah(async (req, res) => {
  const d = profileSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    const t = await db.one(
      `UPDATE tenants SET name=$2, legal_name=$3, document=$4, email=$5, phone=$6, address=$7, timezone=$8 WHERE id=$1
       RETURNING name, legal_name, document, email, phone, address, timezone`,
      [req.auth.tenantId, d.name, d.legal_name, d.document, d.email ?? null, d.phone ?? null, d.address, d.timezone],
    );
    await audit(db, req, 'tenant.profile', 'tenant', req.auth.tenantId);
    return t;
  });
  res.json(row);
}));

r.put('/settings', requirePerm('settings.manage'), ah(async (req, res) => {
  const s = settingsSchema.parse(req.body);
  for (const [day, list] of Object.entries(s.hours)) {
    const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < sorted.length; i++) if (sorted[i].start < sorted[i - 1].end) throw badRequest(`Intervalos sobrepostos no dia ${day}.`);
  }
  const row = await tx(req, async (db) => {
    const t = await db.one('UPDATE tenants SET settings=$2 WHERE id=$1 RETURNING settings', [req.auth.tenantId, JSON.stringify(s)]);
    await audit(db, req, 'tenant.settings', 'tenant', req.auth.tenantId);
    return t;
  });
  res.json(resolveSettings(row.settings));
}));

r.get('/holidays', ah(async (req, res) => {
  res.json(await tx(req, (db) => db.many('SELECT * FROM holidays ORDER BY date')));
}));
r.post('/holidays', requirePerm('settings.manage'), ah(async (req, res) => {
  const d = z.object({ date: v.date, name: v.name }).parse(req.body);
  const row = await tx(req, (db) => db.one(
    'INSERT INTO holidays (tenant_id, date, name) VALUES ($1,$2,$3) RETURNING *', [req.auth.tenantId, d.date, d.name],
  ));
  res.status(201).json(row);
}));
r.delete('/holidays/:id', requirePerm('settings.manage'), ah(async (req, res) => {
  await tx(req, (db) => db.query('DELETE FROM holidays WHERE id=$1', [v.uuid.parse(req.params.id)]));
  res.json({ ok: true });
}));

// Upload de imagens (validação por assinatura binária, não só pelo cabeçalho) -----------------
const MAGIC = [
  { mime: 'image/png', sig: [0x89, 0x50, 0x4e, 0x47] },
  { mime: 'image/jpeg', sig: [0xff, 0xd8, 0xff] },
  { mime: 'image/gif', sig: [0x47, 0x49, 0x46, 0x38] },
  { mime: 'image/webp', sig: [0x52, 0x49, 0x46, 0x46], extra: (b) => b.subarray(8, 12).toString() === 'WEBP' },
];
function sniff(buf) {
  return MAGIC.find((m) => m.sig.every((x, i) => buf[i] === x) && (!m.extra || m.extra(buf)))?.mime;
}

r.post('/files', express.raw({ type: () => true, limit: '3mb' }), ah(async (req, res) => {
  const can = ['branding.manage', 'services.manage', 'staff.manage'].some((p) => req.auth.permissions.has(p));
  if (!can) throw forbidden();
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) throw badRequest('Arquivo vazio.');
  const mime = sniff(buf);
  if (!mime) throw badRequest('Formato não suportado. Envie PNG, JPG, GIF ou WEBP.');
  const row = await tx(req, (db) => db.one(
    'INSERT INTO files (tenant_id, mime, size, data) VALUES ($1,$2,$3,$4) RETURNING id', [req.auth.tenantId, mime, buf.length, buf],
  ));
  res.status(201).json({ url: `/files/${row.id}` });
}));

// Usuários e permissões --------------------------------------------------------------------
const manageUsers = requirePerm('users.manage');

r.get('/users', manageUsers, ah(async (req, res) => {
  const out = await tx(req, async (db) => ({
    users: await db.many(
      `SELECT u.id, u.name, u.email, u.role, u.active, u.staff_id, u.last_login_at, st.name AS staff_name
         FROM users u LEFT JOIN staff st ON st.id=u.staff_id ORDER BY u.role, u.name`),
    roles: Object.fromEntries((await db.many('SELECT role, permissions FROM role_permissions')).map((x) => [x.role, x.permissions])),
  }));
  res.json(out);
}));

const userSchema = z.object({
  name: v.name,
  email: v.email,
  role: z.enum(['admin', 'manager', 'staff']),
  staff_id: v.uuid.nullable().optional(),
  active: z.boolean().default(true),
  password: v.password.optional(),
});

function assertCanManageRole(req, role) {
  if (ROLE_RANK[req.auth.role] <= ROLE_RANK[role] && req.auth.role !== 'owner') {
    throw forbidden('Você só pode gerenciar usuários com perfil inferior ao seu.');
  }
}

r.post('/users', manageUsers, ah(async (req, res) => {
  const d = userSchema.parse(req.body);
  if (!d.password) throw badRequest('Defina uma senha inicial.', { field: 'password' });
  assertCanManageRole(req, d.role);
  const row = await tx(req, async (db) => {
    const plan = await loadPlan(db, req.auth.tenantId);
    if (d.role !== 'admin') assertFeature(plan, 'staff');
    await assertLimit(db, plan, 'max_users');
    const u = await db.one(
      `INSERT INTO users (tenant_id, name, email, password_hash, role, staff_id, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, name, email, role, staff_id, active`,
      [req.auth.tenantId, d.name, d.email, await hashPassword(d.password), d.role, d.staff_id ?? null, d.active],
    );
    await audit(db, req, 'user.create', 'user', u.id, { role: d.role });
    return u;
  });
  res.status(201).json(row);
}));

r.put('/users/:id', manageUsers, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  const d = userSchema.parse(req.body);
  const row = await tx(req, async (db) => {
    const prev = await db.one('SELECT role FROM users WHERE id=$1', [id]);
    if (!prev) throw notFound('Usuário não encontrado.');
    if (prev.role === 'owner') throw forbidden('O proprietário não pode ser alterado por aqui.');
    assertCanManageRole(req, prev.role);
    assertCanManageRole(req, d.role);
    const u = await db.one(
      `UPDATE users SET name=$2, email=$3, role=$4, staff_id=$5, active=$6 WHERE id=$1
       RETURNING id, name, email, role, staff_id, active`,
      [id, d.name, d.email, d.role, d.staff_id ?? null, d.active],
    );
    if (d.password) await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [id, await hashPassword(d.password)]);
    await audit(db, req, 'user.update', 'user', id, { role: d.role, active: d.active });
    return u;
  });
  // revoga sessões do usuário desativado/com senha redefinida (tabela de sessões é de sistema)
  if (!d.active || d.password) await withSystem((db) => db.query('DELETE FROM sessions WHERE subject_id=$1', [id]));
  res.json(row);
}));

r.delete('/users/:id', manageUsers, ah(async (req, res) => {
  const id = v.uuid.parse(req.params.id);
  if (id === req.auth.subjectId) throw badRequest('Você não pode excluir o próprio usuário.');
  await tx(req, async (db) => {
    const prev = await db.one('SELECT role FROM users WHERE id=$1', [id]);
    if (!prev) throw notFound('Usuário não encontrado.');
    if (prev.role === 'owner') throw forbidden('O proprietário não pode ser excluído.');
    assertCanManageRole(req, prev.role);
    await db.query('DELETE FROM users WHERE id=$1', [id]);
    await audit(db, req, 'user.delete', 'user', id);
  });
  res.json({ ok: true });
}));

r.put('/roles/:role', manageUsers, ah(async (req, res) => {
  const role = z.enum(['admin', 'manager', 'staff']).parse(req.params.role);
  const { permissions } = z.object({ permissions: z.array(z.enum(ALL_PERMISSIONS)) }).parse(req.body);
  assertCanManageRole(req, role);
  await tx(req, async (db) => {
    assertFeature(await loadPlan(db, req.auth.tenantId), 'custom_permissions');
    await db.query(
      `INSERT INTO role_permissions (tenant_id, role, permissions) VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id, role) DO UPDATE SET permissions = EXCLUDED.permissions`,
      [req.auth.tenantId, role, [...new Set(permissions)]],
    );
    await audit(db, req, 'role.permissions', 'role', role, { permissions });
  });
  res.json({ ok: true });
}));

r.post('/roles/:role/reset', manageUsers, ah(async (req, res) => {
  const role = z.enum(['admin', 'manager', 'staff']).parse(req.params.role);
  assertCanManageRole(req, role);
  await tx(req, (db) => db.query(
    'UPDATE role_permissions SET permissions=$2 WHERE role=$1', [role, DEFAULT_ROLE_PERMISSIONS[role]],
  ));
  res.json({ ok: true, permissions: DEFAULT_ROLE_PERMISSIONS[role] });
}));

// Auditoria ----------------------------------------------------------------------------------
r.get('/audit', requirePerm('audit.view'), ah(async (req, res) => {
  const rows = await tx(req, async (db) => {
    assertFeature(await loadPlan(db, req.auth.tenantId), 'advanced');
    return db.many('SELECT id, actor_type, actor_name, action, entity, entity_id, meta, ip, created_at FROM audit_logs ORDER BY id DESC LIMIT 300');
  });
  res.json(rows);
}));

export default r;
