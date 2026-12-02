// Teste de ponta a ponta no navegador (Playwright + Chromium).
// Pré-requisito: servidor rodando com o frontend compilado (npm run build && npm start).
// Uso: node e2e/e2e.mjs [baseUrl] [pastaScreenshots]
import { createRequire } from 'node:module'
// usa o Playwright do projeto ou o instalado globalmente
const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright')
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:3000'
const OUT = process.argv[3] ?? 'e2e/screenshots'
const MASTER = { email: process.env.MASTER_EMAIL ?? 'master@agendaflex.local', password: process.env.MASTER_PASSWORD ?? 'Master12345' }
fs.mkdirSync(OUT, { recursive: true })
const run = Date.now().toString(36)
const errors = []
const results = []
const ok = (name) => { results.push(['✔', name]); console.log('✔', name) }
const fail = (name, e) => { results.push(['✖', name, String(e)]); console.log('✖', name, e) }
async function step(name, fn) { try { await fn(); ok(name) } catch (e) { fail(name, e.message?.split('\n')[0]) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const browser = await chromium.launch()
function track(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`[${label}] ${m.text()}`) })
}
const api = (page, method, path, data) => page.request.fetch(`${BASE}/api${path}`, { method, data, headers: { 'X-Requested-With': 'fetch' } }).then(async (r) => {
  const body = await r.json().catch(() => ({})); if (!r.ok()) throw new Error(`${method} ${path} -> ${r.status()} ${JSON.stringify(body)}`); return body
})

async function signup(ctx, company, slug, email, plan) {
  const page = await ctx.newPage(); track(page, slug)
  await page.goto(`${BASE}/cadastro?plano=${plan}`)
  await page.getByLabel('Nome da empresa').fill(company)
  await page.getByLabel('Endereço da sua página de agendamento').fill(slug)
  await page.getByLabel('Seu nome').fill('Dona ' + company.split(' ')[0])
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Senha').fill('Senha1234')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Criar minha empresa' }).click()
  await page.waitForURL('**/app/personalizar**')
  return page
}

const primaryVar = (page) => page.$eval('[data-theme-root]', (el) => el.style.getPropertyValue('--primary'))
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

// ---------------------------------------------------------------------------------------------
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 860 } })
let A, B
const slugA = `aurora-${run}`, slugB = `norte-${run}`

await step('1. Cadastro da empresa A pela interface', async () => { A = await signup(ctxA, 'Salão Aurora', slugA, `aurora-${run}@teste.dev`, 'premium') })
await step('1. Cadastro da empresa B pela interface', async () => { B = await signup(ctxB, 'Barbearia Norte', slugB, `norte-${run}@teste.dev`, 'pro') })

await step('2. Personalização visual A (HEX manual + tema escuro + fonte) com pré-visualização', async () => {
  const hex = A.getByRole('textbox').filter({ hasText: '' }).nth(0)
  await A.getByRole('button', { name: 'Cores' }).click()
  const field = A.locator('label:has-text("Cor principal") + div input.input')
  await field.fill('#e11d48')
  await A.locator('label:has-text("Cor dos botões") + div input.input').fill('#e11d48')
  await A.locator('label:has-text("Cor do menu") + div input.input').fill('#3b0716')
  await A.getByRole('button', { name: 'Estilo' }).click()
  await A.getByRole('button', { name: 'Escuro' }).click()
  await A.getByRole('button', { name: 'Poppins' }).click()
  await A.getByRole('button', { name: 'Página de agendamento' }).click()
  await A.screenshot({ path: `${OUT}/01-personalizar-preview.png` })
  void hex
  await A.getByRole('button', { name: 'Salvar alterações' }).click()
  await A.getByText('Salvo', { exact: true }).waitFor()
  assert((await primaryVar(A)) === '225 29 72', 'tema não aplicado no painel após salvar')
})

await step('2. Personalização visual B (paleta pronta Esmeralda)', async () => {
  await B.getByRole('button', { name: 'Cores' }).click()
  await B.getByRole('button', { name: /Esmeralda/ }).click()
  await B.getByRole('button', { name: 'Salvar alterações' }).click()
  await B.getByText('Salvo', { exact: true }).waitFor()
})

await step('3. Cores de uma empresa não afetam a outra (após recarregar)', async () => {
  await A.goto(`${BASE}/app`); await B.goto(`${BASE}/app`)
  await A.waitForSelector('[data-theme-root]'); await B.waitForSelector('[data-theme-root]')
  const a = await primaryVar(A), b = await primaryVar(B)
  assert(a === '225 29 72', `A=${a}`); assert(b === '5 150 105', `B=${b}`)
  assert(await A.$eval('[data-theme-root]', (el) => el.dataset.theme) === 'dark', 'A deveria ser escuro')
  assert(await B.$eval('[data-theme-root]', (el) => el.dataset.theme) === 'light', 'B deveria ser claro')
})

// Configura horários amplos para o teste ser determinístico
const allDay = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '20:00' }]]))
const settings = { hours: allDay, min_advance_minutes: 0, max_days_ahead: 60, buffer_minutes: 0, slot_step_minutes: 30, cancel_min_hours: 1,
  cancellation_policy: 'Cancele com 1h de antecedência.', allow_client_cancel: true, allow_recurring: true, allow_choose_staff: true, auto_confirm: true, currency: 'BRL' }
let meA, staffA2
await step('4. Funcionários diferentes por empresa (interface)', async () => {
  await api(A, 'PUT', '/app/company/settings', settings); await api(B, 'PUT', '/app/company/settings', settings)
  meA = await api(A, 'GET', '/auth/me')
  await A.goto(`${BASE}/app/equipe`)
  await A.getByRole('button', { name: 'Novo profissional' }).click()
  await A.getByLabel('Nome').first().fill('Carla Coloração')
  await A.getByLabel('Especialidade').fill('Coloração')
  await A.getByRole('button', { name: 'Salvar' }).click()
  await A.getByText('Carla Coloração').first().waitFor()
  staffA2 = (await api(A, 'GET', '/app/staff')).find((s) => s.name === 'Carla Coloração').id
  const bStaff = await api(B, 'GET', '/app/staff')
  assert(!bStaff.some((s) => s.name === 'Carla Coloração'), 'vazamento de profissional entre empresas')
  await A.screenshot({ path: `${OUT}/02-equipe.png` })
})

await step('5. Serviços diferentes por empresa (interface)', async () => {
  await A.goto(`${BASE}/app/servicos`)
  await A.getByRole('button', { name: 'Novo serviço' }).click()
  await A.getByLabel('Nome do serviço').fill('Corte e escova')
  await A.locator('label:has-text("Preço") + div input').fill('120,00')
  await A.getByLabel('Duração').selectOption('60')
  await A.getByRole('checkbox').first().check()
  await A.getByRole('checkbox').nth(1).check()
  await A.getByRole('button', { name: 'Salvar' }).click()
  await A.getByText('Corte e escova').waitFor()
  const meB = await api(B, 'GET', '/auth/me')
  await api(B, 'POST', '/app/services', { name: 'Barba completa', price_cents: 4500, duration_min: 30, staff_ids: [meB.user.staffId] })
  const sa = (await api(A, 'GET', '/app/services')).map((s) => s.name), sb = (await api(B, 'GET', '/app/services')).map((s) => s.name)
  assert(sa.join() === 'Corte e escova' && sb.join() === 'Barba completa', `${sa} | ${sb}`)
  await A.screenshot({ path: `${OUT}/03-servicos.png` })
})

const tomorrow = new Date(Date.now() + 2 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
await step('6. Agendamento pelo painel (novo cliente + horário disponível)', async () => {
  await A.goto(`${BASE}/app/agenda`)
  await A.getByRole('button', { name: 'Novo agendamento' }).click()
  await A.getByRole('button', { name: 'Cadastrar novo cliente' }).click()
  await A.getByLabel('Nome', { exact: true }).fill('Maria Cliente')
  await A.getByLabel('Telefone / WhatsApp').fill('11988887777')
  await A.getByRole('button', { name: 'Cadastrar e selecionar' }).click()
  const svcId = (await api(A, 'GET', '/app/services'))[0].id
  const dlg = A.getByRole('dialog')
  await dlg.getByLabel('Serviço').selectOption(svcId)
  await dlg.getByLabel('Profissional').selectOption(staffA2)
  await dlg.getByLabel('Data').fill(tomorrow)
  await A.getByRole('button', { name: '09:00', exact: true }).click()
  await A.getByRole('button', { name: 'Confirmar agendamento' }).click()
  await A.getByText('Agendamento confirmado.').waitFor()
  await A.getByLabel('Ir para data').fill(tomorrow)
  await A.getByText('09:00 Maria Cliente').waitFor()
  await A.screenshot({ path: `${OUT}/04-agenda-dia.png` })
})

await step('7. Conflito: horário ocupado não aparece e API recusa sobreposição', async () => {
  const slots = await api(A, 'GET', `/app/appointments/availability?serviceId=${(await api(A, 'GET', '/app/services'))[0].id}&staffId=${staffA2}&date=${tomorrow}`)
  assert(!slots.some((s) => ['08:30', '09:00', '09:30'].includes(s.time)), 'horários conflitantes ofertados')
  const svc = (await api(A, 'GET', '/app/services'))[0]
  const client = (await api(A, 'GET', '/app/clients')).rows[0]
  const startsAt = new Date(`${tomorrow}T09:30:00-03:00`).toISOString()
  const r = await A.request.post(`${BASE}/api/app/appointments`, { data: { clientId: client.id, serviceId: svc.id, staffId: staffA2, startsAt, force: true }, headers: { 'X-Requested-With': 'fetch' } })
  assert(r.status() === 409, `esperado 409, veio ${r.status()}`)
})

await step('6. Página pública no celular: agendamento sem conta', async () => {
  const phone = await browser.newContext({ ...devices['iPhone 13'] })
  const p = await phone.newPage(); track(p, 'publico')
  await p.goto(`${BASE}/empresa/${slugA}`)
  await p.getByText('Corte e escova').click()
  await p.getByText('Sem preferência').click()
  await p.getByRole('button', { name: String(Number(tomorrow.slice(8))), exact: true }).click()
  await p.getByRole('button', { name: '14:00', exact: true }).click()
  await p.getByLabel('Nome completo').fill('João do Celular')
  await p.getByLabel('WhatsApp').fill('11977776666')
  assert(await noOverflow(p), 'conteúdo extrapola a largura da tela no celular')
  await p.screenshot({ path: `${OUT}/05-publico-celular-dados.png` })
  await p.getByRole('button', { name: 'Confirmar agendamento' }).click()
  await p.getByText('Agendamento confirmado!').waitFor()
  await p.screenshot({ path: `${OUT}/06-publico-celular-confirmado.png` })
  await p.getByRole('link', { name: 'Ver ou cancelar agendamento' }).click()
  await p.getByText('Código:').waitFor()
  await phone.close()
})

await step('8. Persistência após recarregar a página', async () => {
  await A.reload()
  await A.getByLabel('Ir para data').fill(tomorrow)
  await A.getByText('14:00 João do Celular').waitFor()
  await A.getByText('09:00 Maria Cliente').waitFor()
})

await step('9. Permissões: funcionário vê só a própria agenda e menu restrito', async () => {
  await api(A, 'POST', '/app/company/users', { name: 'Carla Coloração', email: `carla-${run}@teste.dev`, role: 'staff', staff_id: staffA2, password: 'Carla1234' })
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const p = await c.newPage(); track(p, 'funcionaria')
  await p.goto(`${BASE}/login`)
  await p.getByLabel('E-mail').fill(`carla-${run}@teste.dev`); await p.getByLabel('Senha').fill('Carla1234')
  await p.getByRole('button', { name: 'Entrar' }).click()
  await p.waitForURL('**/app/agenda')
  const nav = await p.locator('aside nav').first().innerText()
  assert(!/Financeiro|Personalizar|Usuários/.test(nav), `menu deveria ser restrito: ${nav}`)
  await p.goto(`${BASE}/app/financeiro`); await p.waitForURL('**/app/agenda')
  const mine = await api(p, 'GET', '/app/appointments')
  assert(mine.every((a) => a.staff_id === staffA2), 'vê agenda de outros')
  await p.screenshot({ path: `${OUT}/07-funcionaria.png` })
  await c.close()
})

await step('10. Painel e navegação no celular (menu lateral vira gaveta)', async () => {
  const m = await browser.newContext({ ...devices['Pixel 7'] })
  const p = await m.newPage(); track(p, 'mobile-admin')
  await p.goto(`${BASE}/login`)
  await p.getByLabel('E-mail').fill(`aurora-${run}@teste.dev`); await p.getByLabel('Senha').fill('Senha1234')
  await p.getByRole('button', { name: 'Entrar' }).click(); await p.waitForURL('**/app')
  await p.getByText('Agendamentos hoje').waitFor()
  assert(await noOverflow(p), 'painel extrapola a largura no celular')
  await p.screenshot({ path: `${OUT}/08-painel-celular.png`, fullPage: true })
  await p.getByRole('button', { name: 'Abrir menu' }).click()
  await p.screenshot({ path: `${OUT}/09-menu-celular.png` })
  await p.locator('aside').last().getByRole('link', { name: 'Agenda', exact: true }).click()
  await p.waitForURL('**/app/agenda')
  assert(await noOverflow(p), 'agenda extrapola a largura no celular')
  await p.screenshot({ path: `${OUT}/10-agenda-celular.png` })
  await m.close()
})

await step('11. Isolamento: empresa B não acessa dados de A', async () => {
  const clientA = (await api(A, 'GET', '/app/clients')).rows[0]
  const r = await B.request.get(`${BASE}/api/app/clients/${clientA.id}`)
  assert(r.status() === 404, `esperado 404, veio ${r.status()}`)
  const bClients = await api(B, 'GET', '/app/clients')
  assert(bClients.total === 0, 'B enxerga clientes de A')
})

await step('Dashboard com dados e gráficos', async () => {
  await A.goto(`${BASE}/app`); await A.getByText('Próximos atendimentos').waitFor()
  await A.waitForTimeout(600)
  await A.screenshot({ path: `${OUT}/11-dashboard-aurora.png`, fullPage: true })
  await B.goto(`${BASE}/app`); await B.getByText('Próximos atendimentos').waitFor(); await B.waitForTimeout(400)
  await B.screenshot({ path: `${OUT}/12-dashboard-norte.png` })
})

await step('12. Painel master: login, empresas e bloqueio', async () => {
  const c = await browser.newContext({ viewport: { width: 1366, height: 860 } })
  const p = await c.newPage(); track(p, 'master')
  await p.goto(`${BASE}/master/login`)
  await p.getByLabel('E-mail').fill(MASTER.email); await p.getByLabel('Senha').fill(MASTER.password)
  await p.getByRole('button', { name: 'Entrar' }).click()
  await p.getByText('Visão geral da plataforma').waitFor(); await p.waitForTimeout(400)
  await p.screenshot({ path: `${OUT}/13-master-visao-geral.png` })
  await p.getByRole('link', { name: 'Empresas' }).first().click()
  await p.getByRole('link', { name: 'Barbearia Norte' }).first().click()
  await p.getByRole('button', { name: 'Bloquear' }).click()
  await p.getByLabel('Motivo').fill('Teste de bloqueio')
  await p.getByRole('dialog').getByRole('button', { name: 'Bloquear' }).click()
  await p.getByText('Bloqueada', { exact: true }).first().waitFor()
  const pub = await p.request.get(`${BASE}/api/public/${slugB}`)
  assert(pub.status() === 423, 'página pública deveria estar indisponível')
  await p.getByRole('button', { name: 'Desbloquear' }).click()
  await p.getByText('Ativa', { exact: true }).first().waitFor()
  await p.screenshot({ path: `${OUT}/14-master-empresa.png` })
  await c.close()
})

await step('Sem erros de JavaScript no console', async () => { assert(!errors.length, errors.slice(0, 5).join(' | ')) })

await browser.close()
const failed = results.filter((r) => r[0] === '✖')
console.log(`\n${results.length - failed.length}/${results.length} etapas OK`)
process.exit(failed.length ? 1 : 0)
