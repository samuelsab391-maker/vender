// Testes de integração ponta a ponta da API (banco real PostgreSQL).
// Executar: npm test  (o banco precisa estar migrado)
process.env.NODE_ENV = 'test';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { createApp } from '../src/app.js';
import { pool, withSystem, withTenant } from '../src/db.js';
import { hashPassword, randomToken, sha256 } from '../src/lib/security.js';

let server; let base;
const run = Date.now().toString(36);

/** Cliente HTTP com cookie jar simples. */
function agent() {
  const jar = new Map();
  async function call(method, path, body, extra = {}) {
    const headers = { 'X-Requested-With': 'fetch', ...extra.headers };
    if (body !== undefined && !(body instanceof Buffer)) headers['Content-Type'] = 'application/json';
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : body instanceof Buffer ? body : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';'); const i = kv.indexOf('=');
      const k = kv.slice(0, i); const v = kv.slice(i + 1);
      if (!v || /Expires=Thu, 01 Jan 1970/.test(c)) jar.delete(k); else jar.set(k, v);
    }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  }
  return {
    get: (p, o) => call('GET', p, undefined, o), post: (p, b, o) => call('POST', p, b ?? {}, o),
    put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p), jar,
  };
}

const A = agent(); const B = agent(); const M = agent(); const P = agent(); const S = agent();
const ctx = {};
const allDay = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '20:00' }]]));
const settings = {
  hours: allDay, min_advance_minutes: 0, max_days_ahead: 90, buffer_minutes: 0, slot_step_minutes: 30,
  cancel_min_hours: 1, cancellation_policy: 'Teste', allow_client_cancel: true, allow_recurring: true,
  allow_choose_staff: true, auto_confirm: true, currency: 'BRL',
};
const tomorrow = DateTime.now().setZone('America/Sao_Paulo').plus({ days: 2 }).toISODate();
const at = (hhmm, date = tomorrow) => DateTime.fromISO(`${date}T${hhmm}`, { zone: 'America/Sao_Paulo' }).toUTC().toISO();

before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(async () => {
  // limpeza dos dados criados por este teste
  await withSystem((db) => db.query(`DELETE FROM tenants WHERE slug LIKE $1`, [`%-${run}`]));
  await withSystem((db) => db.query(`DELETE FROM platform_admins WHERE email=$1`, [`master-${run}@teste.dev`]));
  server.close();
  await pool.end();
});

describe('1-3. Cadastro de empresas e personalização isolada', () => {
  test('cadastra duas empresas diferentes', async () => {
    let r = await A.post('/api/auth/signup', {
      companyName: 'Studio Alfa', slug: `alfa-${run}`, ownerName: 'Ana Alfa', email: `ana-${run}@alfa.dev`,
      password: 'Senha1234', planCode: 'premium', acceptTerms: true,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    r = await B.post('/api/auth/signup', {
      companyName: 'Barbearia Beta', slug: `beta-${run}`, ownerName: 'Bruno Beta', email: `bruno-${run}@beta.dev`,
      password: 'Senha1234', planCode: 'basic', acceptTerms: true,
    });
    assert.equal(r.status, 201);
    const dup = await agent().post('/api/auth/signup', {
      companyName: 'Dup', slug: `alfa-${run}`, ownerName: 'X Y', email: `x-${run}@x.dev`, password: 'Senha1234', acceptTerms: true,
    });
    assert.equal(dup.status, 409);
  });

  test('valida dados de cadastro no servidor', async () => {
    const r = await agent().post('/api/auth/signup', { companyName: 'A', slug: 'X!', ownerName: '', email: 'nope', password: '123', acceptTerms: true });
    assert.equal(r.status, 400);
    assert.ok(r.body.fields.slug && r.body.fields.email && r.body.fields.password);
  });

  test('personaliza cada empresa e as cores não se misturam', async () => {
    const meA = (await A.get('/api/auth/me')).body;
    const meB = (await B.get('/api/auth/me')).body;
    ctx.tenantA = meA.tenant.id; ctx.tenantB = meB.tenant.id; ctx.ownerStaffA = meA.user.staffId;
    const brA = { ...meA.tenant.branding, colors: { ...meA.tenant.branding.colors, primary: '#e11d48', button: '#e11d48' }, font: 'Poppins', theme: 'dark' };
    const brB = { ...meB.tenant.branding, colors: { ...meB.tenant.branding.colors, primary: '#16a34a', button: '#16a34a' }, radius: 4 };
    assert.equal((await A.put('/api/app/company/branding', { name: 'Studio Alfa', branding: brA })).status, 200);
    assert.equal((await B.put('/api/app/company/branding', { name: 'Barbearia Beta', branding: brB })).status, 200);
    const bad = await A.put('/api/app/company/branding', { name: 'Studio Alfa', branding: { ...brA, colors: { ...brA.colors, primary: 'red' } } });
    assert.equal(bad.status, 400);
    const pubA = (await P.get(`/api/public/alfa-${run}`)).body;
    const pubB = (await P.get(`/api/public/beta-${run}`)).body;
    assert.equal(pubA.branding.colors.primary, '#e11d48');
    assert.equal(pubA.branding.theme, 'dark');
    assert.equal(pubB.branding.colors.primary, '#16a34a');
    assert.equal(pubB.branding.theme, 'light');
    assert.equal(pubB.branding.radius, 4);
  });

  test('configura funcionamento', async () => {
    assert.equal((await A.put('/api/app/company/settings', settings)).status, 200);
    assert.equal((await B.put('/api/app/company/settings', settings)).status, 200);
  });
});

describe('4-5. Profissionais e serviços', () => {
  test('cria serviços e profissionais diferentes por empresa', async () => {
    let r = await A.post('/api/app/staff', { name: 'Carla Cortes', specialty: 'Coloração', color: '#f59e0b' });
    assert.equal(r.status, 201); ctx.staffA2 = r.body.id;
    r = await A.post('/api/app/services', { name: 'Corte feminino', price_cents: 8000, duration_min: 60, staff_ids: [ctx.ownerStaffA, ctx.staffA2] });
    assert.equal(r.status, 201); ctx.svcA = r.body.id;
    r = await A.post('/api/app/services', { name: 'Escova', price_cents: 5000, duration_min: 30, staff_ids: [ctx.staffA2] });
    ctx.svcA2 = r.body.id;
    const meB = (await B.get('/api/auth/me')).body;
    r = await B.post('/api/app/services', { name: 'Barba', price_cents: 3500, duration_min: 30, staff_ids: [meB.user.staffId] });
    assert.equal(r.status, 201); ctx.svcB = r.body.id; ctx.ownerStaffB = meB.user.staffId;
    const listA = (await A.get('/api/app/services')).body.map((s) => s.name).sort();
    assert.deepEqual(listA, ['Corte feminino', 'Escova']);
    assert.deepEqual((await B.get('/api/app/services')).body.map((s) => s.name), ['Barba']);
  });

  test('não permite vincular serviço a profissional de outra empresa', async () => {
    const r = await A.post('/api/app/services', { name: 'Hack', price_cents: 1, duration_min: 30, staff_ids: [ctx.ownerStaffB] });
    assert.equal(r.status, 400);
  });

  test('expediente individual e bloqueio de horário', async () => {
    const hours = [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({ weekday, start: '08:00', end: '20:00' }));
    assert.equal((await A.put(`/api/app/staff/${ctx.staffA2}/hours`, { hours })).status, 200);
    const r = await A.post('/api/app/staff/blocks', { staff_id: ctx.staffA2, starts_at: at('15:00'), ends_at: at('16:00'), reason: 'Consulta médica' });
    assert.equal(r.status, 201);
    const slots = (await A.get(`/api/app/appointments/availability?serviceId=${ctx.svcA}&staffId=${ctx.staffA2}&date=${tomorrow}`)).body;
    const times = slots.map((s) => s.time);
    assert.ok(times.includes('13:00'));
    assert.ok(!times.includes('15:00') && !times.includes('14:30'), 'bloqueio respeitado');
    assert.ok(!times.includes('11:30'), 'pausa de almoço respeitada (11:30 + 60min invade 12:00)');
  });
});

describe('6-7. Agendamentos e conflitos', () => {
  test('cria cliente e agendamento', async () => {
    let r = await A.post('/api/app/clients', { name: 'Maria Souza', phone: '(11) 98888-7777', email: 'maria@ex.com' });
    assert.equal(r.status, 201); ctx.clientA = r.body.id;
    assert.equal(r.body.phone, '5511988887777');
    r = await A.post('/api/app/appointments', { clientId: ctx.clientA, serviceId: ctx.svcA, staffId: ctx.staffA2, startsAt: at('09:00') });
    assert.equal(r.status, 201, JSON.stringify(r.body)); ctx.apptA = r.body.id;
    assert.equal(r.body.price_cents, 8000);
  });

  test('impede conflito de horário (sobreposição parcial)', async () => {
    const r = await A.post('/api/app/appointments', { clientId: ctx.clientA, serviceId: ctx.svcA2, staffId: ctx.staffA2, startsAt: at('09:30') });
    assert.equal(r.status, 409);
    const forced = await A.post('/api/app/appointments', { clientId: ctx.clientA, serviceId: ctx.svcA2, staffId: ctx.staffA2, startsAt: at('09:30'), force: true });
    assert.equal(forced.status, 409, 'nem encaixe forçado pode sobrepor');
  });

  test('outro profissional pode atender no mesmo horário', async () => {
    const r = await A.post('/api/app/appointments', { clientId: ctx.clientA, serviceId: ctx.svcA, staffId: ctx.ownerStaffA, startsAt: at('09:00') });
    assert.equal(r.status, 201);
    ctx.apptOwner = r.body.id;
  });

  test('corrida concorrente: o banco garante um único vencedor', async () => {
    const reqs = await Promise.all([1, 2, 3, 4].map(() => A.post('/api/app/appointments', {
      clientId: ctx.clientA, serviceId: ctx.svcA2, staffId: ctx.staffA2, startsAt: at('17:00'),
    })));
    assert.equal(reqs.filter((r) => r.status === 201).length, 1);
    assert.equal(reqs.filter((r) => r.status === 409).length, 3);
  });

  test('reagendar, concluir, falta e cancelar', async () => {
    let r = await A.post(`/api/app/appointments/${ctx.apptA}/reschedule`, { startsAt: at('10:00') });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await A.post(`/api/app/appointments/${ctx.apptA}/status`, { status: 'completed' });
    assert.equal(r.status, 200);
    r = await A.post(`/api/app/appointments/${ctx.apptOwner}/status`, { status: 'no_show' });
    assert.equal(r.status, 200);
    r = await A.post(`/api/app/appointments/${ctx.apptOwner}/status`, { status: 'canceled' });
    assert.equal(r.status, 400, 'transição inválida bloqueada');
  });

  test('recorrência depende do plano', async () => {
    const r = await B.post('/api/app/appointments', {
      clientId: '00000000-0000-4000-8000-000000000000', serviceId: ctx.svcB, staffId: ctx.ownerStaffB, startsAt: at('18:00'),
      recurrence: { frequency: 'weekly', count: 3 },
    });
    assert.equal(r.status, 403);
  });

  test('agendamento recorrente (tudo ou nada)', async () => {
    const r = await A.post('/api/app/appointments', {
      clientId: ctx.clientA, serviceId: ctx.svcA2, staffId: ctx.staffA2, startsAt: at('18:00'),
      recurrence: { frequency: 'weekly', count: 3 },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.appointments.length, 3);
  });

  test('página pública: agenda sem conta e cancela pelo link', async () => {
    const pub = (await P.get(`/api/public/alfa-${run}`)).body;
    assert.ok(pub.services.find((s) => s.id === ctx.svcA));
    const slots = (await P.get(`/api/public/alfa-${run}/availability?serviceId=${ctx.svcA}&date=${tomorrow}`)).body;
    assert.ok(slots.length > 0);
    assert.ok(!slots.find((s) => s.time === '17:00' && s.staffIds.includes(ctx.staffA2)), 'horário ocupado não aparece');
    assert.ok(!slots.find((s) => s.time === '16:30' && s.staffIds.includes(ctx.staffA2)), 'serviço de 60min não invade o próximo');
    const slot = slots.find((s) => s.time === '13:00');
    let r = await P.post(`/api/public/alfa-${run}/book`, {
      serviceId: ctx.svcA, staffId: null, startsAt: slot.startsAt, name: 'João Público', phone: '11977776666',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { code, token } = r.body;
    r = await P.get(`/api/public/alfa-${run}/appointments/${code}?token=${token}`);
    assert.equal(r.body.service_name, 'Corte feminino');
    r = await P.get(`/api/public/alfa-${run}/appointments/${code}?token=errado1234567`);
    assert.equal(r.status, 404);
    r = await P.post(`/api/public/alfa-${run}/appointments/${code}/cancel`, { token });
    assert.equal(r.status, 200);
  });

  test('cadastro opcional do cliente na página pública', async () => {
    const slots = (await S.get(`/api/public/alfa-${run}/availability?serviceId=${ctx.svcA2}&date=${tomorrow}`)).body;
    const r = await S.post(`/api/public/alfa-${run}/book`, {
      serviceId: ctx.svcA2, staffId: ctx.staffA2, startsAt: slots[0].startsAt, name: 'Paula Conta', phone: '11955554444', password: 'Cliente123',
    });
    assert.equal(r.status, 201);
    const mine = await S.get(`/api/public/alfa-${run}/client/appointments`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.appointments.length, 1);
    // A sessão de cliente de uma empresa não vale em outra
    assert.equal((await S.get(`/api/public/beta-${run}/client/appointments`)).status, 401);
  });
});

describe('8. Persistência', () => {
  test('dados permanecem após novo login (nova sessão)', async () => {
    const fresh = agent();
    assert.equal((await fresh.post('/api/auth/login', { email: `ana-${run}@alfa.dev`, password: 'Senha1234' })).status, 200);
    const clients = (await fresh.get('/api/app/clients')).body;
    assert.ok(clients.rows.find((c) => c.name === 'Maria Souza'));
    const me = (await fresh.get('/api/auth/me')).body;
    assert.equal(me.tenant.branding.colors.primary, '#e11d48');
    await fresh.post('/api/auth/logout');
    assert.equal((await fresh.get('/api/auth/me')).status, 401);
  });
});

describe('9. Permissões', () => {
  test('funcionário vê apenas o permitido', async () => {
    let r = await A.post('/api/app/company/users', {
      name: 'Carla Cortes', email: `carla-${run}@alfa.dev`, role: 'staff', staff_id: ctx.staffA2, password: 'Carla1234',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const C = agent();
    assert.equal((await C.post('/api/auth/login', { email: `carla-${run}@alfa.dev`, password: 'Carla1234' })).status, 200);
    assert.equal((await C.get('/api/app/clients')).status, 200);
    assert.equal((await C.post('/api/app/services', { name: 'X', price_cents: 1, duration_min: 30 })).status, 403);
    assert.equal((await C.get('/api/app/finance/summary?from=2026-01-01&to=2026-12-31')).status, 403);
    assert.equal((await C.get('/api/app/dashboard')).status, 403);
    assert.equal((await C.put('/api/app/company/branding', {})).status, 403);
    const appts = (await C.get('/api/app/appointments')).body;
    assert.ok(appts.length > 0 && appts.every((a) => a.staff_id === ctx.staffA2), 'somente a própria agenda');
    r = await C.post('/api/app/appointments', { clientId: ctx.clientA, serviceId: ctx.svcA, staffId: ctx.ownerStaffA, startsAt: at('14:00') });
    assert.equal(r.status, 403, 'não agenda para outro profissional');
    ctx.C = C;
  });

  test('perfil personalizado passa a valer imediatamente', async () => {
    const perms = ['appointments.manage', 'clients.view', 'dashboard.view'];
    assert.equal((await A.put('/api/app/company/roles/staff', { permissions: perms })).status, 200);
    assert.equal((await ctx.C.get('/api/app/dashboard')).status, 200);
  });

  test('gerente não pode criar administrador', async () => {
    await A.post('/api/app/company/users', { name: 'Gerson Gerente', email: `ger-${run}@alfa.dev`, role: 'manager', password: 'Gerente123' });
    const G = agent();
    await G.post('/api/auth/login', { email: `ger-${run}@alfa.dev`, password: 'Gerente123' });
    const r = await G.post('/api/app/company/users', { name: 'Novo Admin', email: `adm-${run}@alfa.dev`, role: 'admin', password: 'Admin1234' });
    assert.equal(r.status, 403);
  });

  test('recursos do plano são validados no servidor', async () => {
    assert.equal((await B.get('/api/app/finance/summary?from=2026-01-01&to=2026-12-31')).status, 403);
    assert.equal((await B.post('/api/app/staff', { name: 'Segundo Barbeiro' })).status, 403, 'limite de profissionais do Básico');
    assert.equal((await A.get('/api/app/finance/summary?from=2026-01-01&to=2026-12-31')).status, 200);
  });
});

describe('10. Financeiro', () => {
  test('pagamento associado ao agendamento', async () => {
    const r = await A.post('/api/app/finance/payments', {
      appointment_id: ctx.apptA, description: 'Corte', amount_cents: 8000, method: 'pix', status: 'paid',
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.client_id, ctx.clientA);
    await A.post('/api/app/finance/expenses', { description: 'Aluguel', category: 'Fixas', amount_cents: 150000, date: tomorrow });
    const today = DateTime.now().setZone('America/Sao_Paulo').toISODate();
    const s = (await A.get(`/api/app/finance/summary?from=${today}&to=${tomorrow}`)).body;
    assert.equal(s.received, 8000);
    assert.equal(s.expenses, 150000);
    const client = (await A.get(`/api/app/clients/${ctx.clientA}`)).body;
    assert.equal(client.total_spent_cents, 8000);
  });
});

describe('11. Isolamento entre empresas', () => {
  test('empresa B não acessa registros da empresa A por ID', async () => {
    assert.equal((await B.get(`/api/app/clients/${ctx.clientA}`)).status, 404);
    assert.equal((await B.get(`/api/app/appointments/${ctx.apptA}`)).status, 404);
    assert.equal((await B.put(`/api/app/services/${ctx.svcA}`, { name: 'Invadido', price_cents: 0, duration_min: 30 })).status, 404);
    assert.equal((await B.post(`/api/app/appointments/${ctx.apptA}/status`, { status: 'canceled' })).status, 404);
    assert.equal((await B.del(`/api/app/clients/${ctx.clientA}`)).status, 404);
    const r = await B.post('/api/app/appointments', { clientId: ctx.clientA, serviceId: ctx.svcB, staffId: ctx.ownerStaffB, startsAt: at('09:00') });
    assert.equal(r.status, 400, 'cliente de outra empresa é tratado como inexistente');
    const listB = (await B.get('/api/app/clients')).body;
    assert.equal(listB.total, 0);
  });

  test('RLS no banco bloqueia mesmo consultas sem filtro de empresa', async () => {
    const rows = await withTenant(ctx.tenantB, (db) => db.many('SELECT id FROM clients'));
    assert.equal(rows.length, 0);
    const leak = await withTenant(ctx.tenantB, (db) => db.many('SELECT id FROM appointments WHERE tenant_id=$1', [ctx.tenantA]));
    assert.equal(leak.length, 0);
    await assert.rejects(
      withTenant(ctx.tenantB, (db) => db.query(`INSERT INTO clients (tenant_id, name, phone) VALUES ($1,'X','5511900000000')`, [ctx.tenantA])),
      /row-level security/,
    );
  });
});

describe('12. Painel master', () => {
  test('login master separado do admin de empresa', async () => {
    await withSystem(async (db) => db.query(
      'INSERT INTO platform_admins (name, email, password_hash) VALUES ($1,$2,$3)', ['Master Teste', `master-${run}@teste.dev`, await hashPassword('Master1234')]));
    assert.equal((await A.get('/api/master/stats')).status, 401, 'admin de empresa não acessa o master');
    assert.equal((await M.post('/api/master/login', { email: `ana-${run}@alfa.dev`, password: 'Senha1234' })).status, 401);
    assert.equal((await M.post('/api/master/login', { email: `master-${run}@teste.dev`, password: 'Master1234' })).status, 200);
    assert.equal((await M.get('/api/app/clients')).status, 401, 'master não é usuário de empresa');
    const stats = (await M.get('/api/master/stats')).body;
    assert.ok(stats.totals.tenants >= 2);
    const list = (await M.get(`/api/master/tenants?search=${run}`)).body;
    assert.equal(list.length, 2);
  });

  test('bloqueia e desbloqueia empresa', async () => {
    let r = await M.post(`/api/master/tenants/${ctx.tenantB}/block`, { reason: 'Inadimplência' });
    assert.equal(r.status, 200);
    assert.equal((await B.get('/api/auth/me')).status, 401, 'sessões revogadas');
    r = await agent().post('/api/auth/login', { email: `bruno-${run}@beta.dev`, password: 'Senha1234' });
    assert.equal(r.status, 400);
    assert.equal((await P.get(`/api/public/beta-${run}`)).status, 423);
    assert.equal((await M.post(`/api/master/tenants/${ctx.tenantB}/unblock`)).status, 200);
    assert.equal((await B.post('/api/auth/login', { email: `bruno-${run}@beta.dev`, password: 'Senha1234' })).status, 200);
  });

  test('altera plano e limites', async () => {
    const plans = (await M.get('/api/master/plans')).body;
    const pro = plans.find((p) => p.code === 'pro');
    assert.equal((await M.put(`/api/master/tenants/${ctx.tenantB}`, { name: 'Barbearia Beta', slug: `beta-${run}`, planCode: 'pro' })).status, 200);
    assert.equal((await B.get('/api/app/finance/summary?from=2026-01-01&to=2026-12-31')).status, 200, 'upgrade libera recurso');
    assert.ok(pro.limits.max_staff >= 1);
  });

  test('exclusão segura exige senha e confirmação do endereço', async () => {
    let r = await M.post(`/api/master/tenants/${ctx.tenantB}/delete`, { password: 'errada', confirmSlug: `beta-${run}` });
    assert.equal(r.status, 400);
    r = await M.post(`/api/master/tenants/${ctx.tenantB}/delete`, { password: 'Master1234', confirmSlug: 'outro' });
    assert.equal(r.status, 400);
    r = await M.post(`/api/master/tenants/${ctx.tenantB}/delete`, { password: 'Master1234', confirmSlug: `beta-${run}` });
    assert.equal(r.status, 200);
    assert.equal((await P.get(`/api/public/beta-${run}`)).status, 404);
    r = await M.post(`/api/master/tenants/${ctx.tenantB}/restore`);
    assert.equal(r.status, 200);
  });
});

describe('Segurança adicional', () => {
  test('CSRF: requisição sem cabeçalho é bloqueada', async () => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 403);
  });

  test('redefinição de senha com token de uso único', async () => {
    const token = randomToken();
    const uid = await withSystem((db) => db.val('SELECT id FROM users WHERE email=$1', [`ana-${run}@alfa.dev`]));
    await withSystem((db) => db.query(`INSERT INTO password_resets (kind, subject_id, token_hash, expires_at) VALUES ('user',$1,$2, now()+interval '1 hour')`, [uid, sha256(token)]));
    assert.equal((await agent().post('/api/auth/reset', { token, password: 'NovaSenha99' })).status, 200);
    assert.equal((await agent().post('/api/auth/reset', { token, password: 'OutraSenha99' })).status, 400, 'token já usado');
    assert.equal((await agent().post('/api/auth/login', { email: `ana-${run}@alfa.dev`, password: 'NovaSenha99' })).status, 200);
    assert.equal((await agent().post('/api/auth/forgot', { email: 'naoexiste@x.dev' })).status, 200, 'não revela contas');
  });

  test('upload aceita apenas imagens reais', async () => {
    const A2 = agent();
    await A2.post('/api/auth/login', { email: `ana-${run}@alfa.dev`, password: 'NovaSenha99' });
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
    let r = await A2.post('/api/app/company/files', png, { headers: { 'Content-Type': 'image/png' } });
    assert.equal(r.status, 201);
    const img = await fetch(base + r.body.url);
    assert.equal(img.headers.get('content-type'), 'image/png');
    r = await A2.post('/api/app/company/files', Buffer.from('<script>alert(1)</script>'), { headers: { 'Content-Type': 'image/png' } });
    assert.equal(r.status, 400);
  });

  test('auditoria registra ações importantes', async () => {
    const n = await withSystem((db) => db.val(`SELECT count(*) FROM audit_logs WHERE tenant_id=$1`, [ctx.tenantA]));
    assert.ok(n > 10);
  });
});
