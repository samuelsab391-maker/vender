import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { phoneMask, typingPhone } from '../../lib/format'
import type { Settings } from '../../lib/types'
import { HoursEditor } from '../../components/HoursEditor'
import { Button, Card, IconButton, Input, PageHeader, SaveStatus, Select, Textarea, Toggle, useToast } from '../../components/ui'

const TIMEZONES = ['America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Rio_Branco', 'America/Noronha', 'America/Porto_Velho', 'America/Boa_Vista', 'Europe/Lisbon', 'America/New_York']

export default function SettingsPage() {
  const { me, feature } = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const [s, setS] = useState<Settings>(me.tenant.settings)
  const [p, setP] = useState({ name: me.tenant.name, legal_name: me.tenant.legal_name ?? '', document: me.tenant.document ?? '', email: me.tenant.email ?? '', phone: phoneMask(me.tenant.phone), address: me.tenant.address ?? '', timezone: me.tenant.timezone })
  const [state, setState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [pState, setPState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [errs, setErrs] = useState<Record<string, string>>({})
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(me.tenant.settings), [s, me])
  useEffect(() => { if (dirty) setState('dirty') }, [dirty])
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }))

  async function save() {
    setState('saving')
    try {
      const r = await api.put('/app/company/settings', s)
      qc.setQueryData(['me'], (o: any) => o && ({ ...o, tenant: { ...o.tenant, settings: r } }))
      qc.invalidateQueries({ queryKey: ['slots'] })
      setState('saved'); toast.success('Configurações salvas.')
    } catch (e) { setState('error'); toast.fromError(e) }
  }
  async function saveProfile() {
    setPState('saving'); setErrs({})
    try {
      const body = { ...p, phone: me.tenant.phone && p.phone === phoneMask(me.tenant.phone) ? me.tenant.phone : p.phone }
      const r = await api.put('/app/company/profile', body)
      qc.setQueryData(['me'], (o: any) => o && ({ ...o, tenant: { ...o.tenant, ...r } }))
      setPState('saved'); toast.success('Dados da empresa salvos.')
    } catch (e) { setPState('error'); if ((e as ApiError).fields) setErrs((e as ApiError).fields!); toast.fromError(e) }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Funcionamento" subtitle="Horários, regras de agendamento e dados da empresa."
        actions={<><SaveStatus state={state} /><Button onClick={save} loading={state === 'saving'} disabled={!dirty}>Salvar regras e horários</Button></>} />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-semibold">Horário de funcionamento</h2>
          <p className="mb-4 text-sm muted">Para pausas (ex.: almoço), use dois intervalos no mesmo dia.</p>
          <HoursEditor value={s.hours} onChange={(h) => set('hours', h)} />
        </Card>

        <div className="space-y-6">
          <Card className="space-y-4 p-5">
            <h2 className="font-semibold">Regras de agendamento</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Antecedência mínima para agendar" value={s.min_advance_minutes} onChange={(e) => set('min_advance_minutes', Number(e.target.value))}>
                {[[0, 'Sem antecedência'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [240, '4 horas'], [720, '12 horas'], [1440, '1 dia'], [2880, '2 dias']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <Input label="Limite de dias futuros" type="number" min={1} max={365} value={s.max_days_ahead} onChange={(e) => set('max_days_ahead', Number(e.target.value))} />
              <Select label="Tempo entre atendimentos" value={s.buffer_minutes} onChange={(e) => set('buffer_minutes', Number(e.target.value))}>
                {[0, 5, 10, 15, 20, 30, 45, 60].map((v) => <option key={v} value={v}>{v ? `${v} minutos` : 'Nenhum'}</option>)}
              </Select>
              <Select label="Intervalo da grade de horários" value={s.slot_step_minutes} onChange={(e) => set('slot_step_minutes', Number(e.target.value))}>
                {[5, 10, 15, 20, 30, 60].map((v) => <option key={v} value={v}>A cada {v} min</option>)}
              </Select>
            </div>
            <Toggle checked={s.auto_confirm} onChange={(v) => set('auto_confirm', v)} label="Confirmar agendamentos online automaticamente" description="Desligado: agendamentos da página ficam pendentes até você confirmar." />
            <Toggle checked={s.allow_choose_staff} onChange={(v) => set('allow_choose_staff', v)} label="Cliente pode escolher o profissional" />
            <Toggle checked={s.allow_recurring} onChange={(v) => set('allow_recurring', v)} disabled={!feature('recurring')}
              label="Agendamentos recorrentes" description={feature('recurring') ? 'Permite criar séries semanais, quinzenais ou mensais no painel.' : 'Disponível no plano Premium.'} />
          </Card>

          <Card className="space-y-4 p-5">
            <h2 className="font-semibold">Política de cancelamento</h2>
            <Toggle checked={s.allow_client_cancel} onChange={(v) => set('allow_client_cancel', v)} label="Cliente pode cancelar pela internet" />
            <Input label="Antecedência mínima para cancelar (horas)" type="number" min={0} value={s.cancel_min_hours} onChange={(e) => set('cancel_min_hours', Number(e.target.value))} />
            <Textarea label="Texto exibido ao cliente" value={s.cancellation_policy} onChange={(e) => set('cancellation_policy', e.target.value)} />
          </Card>
        </div>

        <Holidays />

        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Dados da empresa</h2><SaveStatus state={pState} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Nome comercial" value={p.name} onChange={(e) => { setP({ ...p, name: e.target.value }); setPState('dirty') }} error={errs.name} />
            <Input label="Razão social" value={p.legal_name} onChange={(e) => { setP({ ...p, legal_name: e.target.value }); setPState('dirty') }} />
            <Input label="CPF/CNPJ" value={p.document} onChange={(e) => { setP({ ...p, document: e.target.value }); setPState('dirty') }} />
            <Input label="E-mail" value={p.email} onChange={(e) => { setP({ ...p, email: e.target.value }); setPState('dirty') }} error={errs.email} />
            <Input label="Telefone" value={p.phone} onChange={(e) => { setP({ ...p, phone: typingPhone(e.target.value) }); setPState('dirty') }} error={errs.phone} />
            <Select label="Fuso horário" value={p.timezone} onChange={(e) => { setP({ ...p, timezone: e.target.value }); setPState('dirty') }}>
              {TIMEZONES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
            </Select>
            <Input label="Endereço" value={p.address} onChange={(e) => { setP({ ...p, address: e.target.value }); setPState('dirty') }} className="sm:col-span-2" />
          </div>
          <div className="flex justify-end"><Button onClick={saveProfile} loading={pState === 'saving'}>Salvar dados</Button></div>
        </Card>
      </div>
    </div>
  )
}

function Holidays() {
  const toast = useToast()
  const q = useQuery<any[]>({ queryKey: ['holidays'], queryFn: () => api.get('/app/company/holidays') })
  const [f, setF] = useState({ date: '', name: '' })
  async function add() {
    try { await api.post('/app/company/holidays', f); setF({ date: '', name: '' }); q.refetch(); toast.success('Feriado adicionado.') } catch (e) { toast.fromError(e) }
  }
  async function remove(id: string) { try { await api.del(`/app/company/holidays/${id}`); q.refetch() } catch (e) { toast.fromError(e) } }
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Feriados e dias fechados</h2>
      <p className="mb-4 text-sm muted">Nesses dias nenhum horário é oferecido.</p>
      <form className="grid gap-2 sm:grid-cols-[160px_1fr_auto]" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required aria-label="Data" />
        <input className="input" placeholder="Ex.: Natal" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required aria-label="Nome" />
        <Button type="submit">Adicionar</Button>
      </form>
      <ul className="mt-4 divide-y divide-ink/5">
        {(q.data ?? []).map((h) => (
          <li key={h.id} className="flex items-center justify-between py-2 text-sm">
            <span><b>{h.date.split('-').reverse().join('/')}</b> — {h.name}</span>
            <IconButton label="Remover" onClick={() => remove(h.id)}><Trash2 className="h-4 w-4 text-red-500" /></IconButton>
          </li>
        ))}
        {!q.data?.length && <p className="py-2 text-sm muted">Nenhum feriado cadastrado.</p>}
      </ul>
    </Card>
  )
}
