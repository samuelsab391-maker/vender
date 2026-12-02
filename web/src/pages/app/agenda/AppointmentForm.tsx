import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, UserPlus, X } from 'lucide-react'
import { api, ApiError, qs } from '../../../lib/api'
import { useSession } from '../../../lib/auth'
import { useServices, useStaff } from '../../../lib/queries'
import { duration, money, phoneMask, todayIn, typingPhone, zonedToUtc, zonedParts } from '../../../lib/format'
import type { Appointment, Slot } from '../../../lib/types'
import { Button, cx, Input, Modal, MoneyInput, Select, Spinner, Textarea, Toggle, useToast } from '../../../components/ui'

type Initial = { date?: string; time?: string; staffId?: string; clientId?: string; clientName?: string }

export default function AppointmentForm({ open, onClose, initial, reschedule }: {
  open: boolean; onClose: () => void; initial?: Initial; reschedule?: Appointment | null
}) {
  const { me, tz, can, feature } = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const services = useServices().data?.filter((s) => s.active) ?? []
  const staffAll = useStaff().data?.filter((s) => s.active) ?? []
  const ownOnly = !can('appointments.view_all')

  const [client, setClient] = useState<{ id: string; name: string } | null>(null)
  const [serviceId, setServiceId] = useState('')
  const [staffId, setStaffId] = useState('')
  const [date, setDate] = useState(todayIn(tz))
  const [time, setTime] = useState('')
  const [force, setForce] = useState(false)
  const [price, setPrice] = useState(0)
  const [notes, setNotes] = useState('')
  const [recurring, setRecurring] = useState(false)
  const [freq, setFreq] = useState<'weekly' | 'biweekly' | 'monthly'>('weekly')
  const [count, setCount] = useState(4)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError(''); setForce(false); setRecurring(false); setNotes('')
    if (reschedule) {
      const p = zonedParts(new Date(reschedule.starts_at), tz)
      setServiceId(reschedule.service_id); setStaffId(reschedule.staff_id); setDate(p.date); setTime('')
      setClient({ id: reschedule.client_id, name: reschedule.client_name })
    } else {
      setClient(initial?.clientId ? { id: initial.clientId, name: initial.clientName ?? '' } : null)
      setServiceId(''); setDate(initial?.date ?? todayIn(tz)); setTime(initial?.time ?? '')
      setStaffId(ownOnly ? me.user.staffId ?? '' : initial?.staffId ?? '')
    }
  }, [open]) // eslint-disable-line

  const service = services.find((s) => s.id === serviceId)
  const staffForService = useMemo(() => staffAll.filter((s) => !serviceId || s.service_ids.includes(serviceId)), [staffAll, serviceId])
  useEffect(() => { if (service && !reschedule) setPrice(service.price_cents) }, [serviceId]) // eslint-disable-line
  useEffect(() => { if (staffId && serviceId && !staffForService.some((s) => s.id === staffId) && !ownOnly) setStaffId('') }, [serviceId]) // eslint-disable-line

  const slotsQ = useQuery<Slot[]>({
    queryKey: ['slots', serviceId, staffId, date, reschedule?.id],
    queryFn: () => api.get(`/app/appointments/availability${qs({ serviceId, staffId, date, excludeId: reschedule?.id })}`),
    enabled: open && !!serviceId && !!date && !force,
  })

  const chosenSlot = slotsQ.data?.find((s) => s.time === time)
  const effectiveStaff = staffId || chosenSlot?.staffIds[0] || ''

  async function submit() {
    setError('')
    if (!reschedule && !client) return setError('Selecione o cliente.')
    if (!serviceId) return setError('Selecione o serviço.')
    if (!time) return setError('Escolha um horário.')
    if (!effectiveStaff) return setError('Selecione o profissional.')
    if (!force && !chosenSlot) return setError('Horário indisponível. Escolha outro.')
    const startsAt = force ? zonedToUtc(date, time, tz) : chosenSlot!.startsAt
    setSaving(true)
    try {
      if (reschedule) {
        await api.post(`/app/appointments/${reschedule.id}/reschedule`, { startsAt, staffId: effectiveStaff, force })
        toast.success('Agendamento reagendado.')
      } else {
        await api.post('/app/appointments', {
          clientId: client!.id, serviceId, staffId: effectiveStaff, startsAt, priceCents: price, notes: notes || null, force,
          ...(recurring ? { recurrence: { frequency: freq, count } } : {}),
        })
        toast.success(recurring ? `${count} agendamentos criados.` : 'Agendamento confirmado.')
      }
      qc.invalidateQueries({ queryKey: ['appointments'] }); qc.invalidateQueries({ queryKey: ['dashboard'] })
      qc.invalidateQueries({ queryKey: ['appointment'] }); qc.invalidateQueries({ queryKey: ['slots'] })
      onClose()
    } catch (e) {
      setError((e as ApiError).message)
      if ((e as ApiError).status === 409) slotsQ.refetch()
    } finally { setSaving(false) }
  }

  const canRecur = feature('recurring') && me.tenant.settings.allow_recurring && !reschedule

  return (
    <Modal open={open} onClose={onClose} size="lg" title={reschedule ? `Reagendar — ${reschedule.client_name}` : 'Novo agendamento'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button onClick={submit} loading={saving}>{reschedule ? 'Confirmar reagendamento' : 'Confirmar agendamento'}</Button>
      </>}>
      <div className="space-y-4">
        {!reschedule && <ClientPicker value={client} onChange={setClient} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Serviço" value={serviceId} onChange={(e) => setServiceId(e.target.value)} disabled={!!reschedule}>
            <option value="">Selecione...</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name} · {duration(s.duration_min)} · {money(s.price_cents)}</option>)}
          </Select>
          <Select label="Profissional" value={staffId} onChange={(e) => { setStaffId(e.target.value); setTime('') }} disabled={ownOnly}>
            <option value="">{force ? 'Selecione...' : 'Qualquer disponível'}</option>
            {staffForService.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Data" type="date" value={date} onChange={(e) => { setDate(e.target.value); setTime('') }} />
          {can('appointments.view_all') && (
            <div className="sm:pt-7"><Toggle checked={force} onChange={(v) => { setForce(v); setTime('') }} label="Encaixe (horário livre)" description="Ignora expediente e grade, mas nunca sobrepõe outro atendimento." /></div>
          )}
        </div>

        {force ? (
          <Input label="Horário" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="max-w-[200px]" />
        ) : (
          <div>
            <span className="label">Horários disponíveis</span>
            {!serviceId ? <p className="text-sm muted">Selecione um serviço para ver os horários.</p>
              : slotsQ.isLoading ? <div className="py-4"><Spinner /></div>
              : slotsQ.error ? <p className="text-sm text-red-500">{(slotsQ.error as Error).message}</p>
              : !slotsQ.data?.length ? <p className="rounded-brand-sm bg-ink/5 px-3 py-3 text-sm muted">Nenhum horário disponível nesta data. Tente outro dia{can('appointments.view_all') ? ' ou use o encaixe' : ''}.</p>
              : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {slotsQ.data.map((s) => (
                    <button key={s.time} type="button" onClick={() => setTime(s.time)}
                      className={cx('rounded-brand-sm border py-2 text-sm font-medium transition', time === s.time ? 'border-brand bg-brand text-white' : 'border-ink/15 hover:border-brand hover:text-brand')}>
                      {s.time}
                    </button>
                  ))}
                </div>
              )}
            {chosenSlot && !staffId && <p className="mt-2 text-xs muted">Profissional: {staffAll.find((s) => s.id === chosenSlot.staffIds[0])?.name}</p>}
          </div>
        )}

        {!reschedule && (
          <div className="grid gap-4 sm:grid-cols-2">
            <MoneyInput label="Preço" value={price} onChange={setPrice} />
            <Textarea label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="sm:row-span-2" />
          </div>
        )}
        {canRecur && (
          <div className="rounded-brand-sm border border-ink/10 p-3">
            <Toggle checked={recurring} onChange={setRecurring} label="Repetir agendamento" description="Cria uma série; se algum horário estiver ocupado, nada é criado e o conflito é informado." />
            {recurring && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Select label="Frequência" value={freq} onChange={(e) => setFreq(e.target.value as any)}>
                  <option value="weekly">Semanal</option><option value="biweekly">Quinzenal</option><option value="monthly">Mensal</option>
                </Select>
                <Input label="Quantidade" type="number" min={2} max={52} value={count} onChange={(e) => setCount(Math.max(2, Math.min(52, Number(e.target.value))))} />
              </div>
            )}
          </div>
        )}
        {error && <p className="rounded-brand-sm bg-red-500/10 px-3 py-2 text-sm text-red-600" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

function ClientPicker({ value, onChange }: { value: { id: string; name: string } | null; onChange: (c: { id: string; name: string } | null) => void }) {
  const { can } = useSession()
  const toast = useToast()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [creating, setCreating] = useState(false)
  const [nc, setNc] = useState({ name: '', phone: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDebounced(search), 250); return () => clearTimeout(t) }, [search])
  const q = useQuery({
    queryKey: ['client-search', debounced],
    queryFn: () => api.get(`/app/clients${qs({ search: debounced, pageSize: 8, sort: 'recent' })}`),
    enabled: !value && !creating,
  })

  if (value) {
    return (
      <div>
        <span className="label">Cliente</span>
        <div className="flex items-center justify-between rounded-brand-sm border border-brand/40 bg-brand/5 px-3 py-2">
          <span className="font-medium">{value.name}</span>
          <button type="button" onClick={() => onChange(null)} className="text-ink/60 hover:text-ink" aria-label="Trocar cliente"><X className="h-4 w-4" /></button>
        </div>
      </div>
    )
  }
  async function create() {
    setErrs({}); setBusy(true)
    try {
      const c = await api.post('/app/clients', { name: nc.name, phone: nc.phone })
      qc.invalidateQueries({ queryKey: ['clients'] })
      onChange({ id: c.id, name: c.name }); setCreating(false); setNc({ name: '', phone: '' })
    } catch (e) {
      const err = e as ApiError
      if (err.fields) setErrs(err.fields); else toast.fromError(e)
    } finally { setBusy(false) }
  }
  if (creating) {
    return (
      <div className="rounded-brand-sm border border-ink/10 p-3">
        <p className="mb-3 text-sm font-semibold">Novo cliente</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Nome" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} error={errs.name} autoFocus />
          <Input label="Telefone / WhatsApp" inputMode="tel" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: typingPhone(e.target.value) })} error={errs.phone} />
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setCreating(false)}>Voltar</Button>
          <Button size="sm" onClick={create} loading={busy}>Cadastrar e selecionar</Button>
        </div>
      </div>
    )
  }
  return (
    <div>
      <span className="label">Cliente</span>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
        <input className="input pl-9" placeholder="Buscar por nome, telefone ou e-mail" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
      </div>
      <div className="mt-2 max-h-48 overflow-y-auto rounded-brand-sm border border-ink/10">
        {q.isLoading ? <div className="p-3"><Spinner /></div> : (q.data?.rows ?? []).map((c: any) => (
          <button key={c.id} type="button" onClick={() => onChange({ id: c.id, name: c.name })}
            className="flex w-full items-center justify-between gap-2 border-b border-ink/5 px-3 py-2 text-left text-sm last:border-0 hover:bg-brand/5">
            <span className="truncate font-medium">{c.name}</span><span className="shrink-0 text-xs muted">{phoneMask(c.phone)}</span>
          </button>
        ))}
        {!q.isLoading && !q.data?.rows?.length && <p className="p-3 text-sm muted">Nenhum cliente encontrado.</p>}
      </div>
      {can('clients.manage') && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setCreating(true); setNc({ name: /\d/.test(search) ? '' : search, phone: /\d/.test(search) ? typingPhone(search) : '' }) }}>
          <UserPlus className="h-4 w-4" />Cadastrar novo cliente
        </Button>
      )}
    </div>
  )
}
