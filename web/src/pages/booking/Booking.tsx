import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Building2, CalendarCheck2, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, MapPin, Phone, User, UserCircle2 } from 'lucide-react'
import { api, ApiError, qs } from '../../lib/api'
import { dateLabel, duration, fmtDateTime, money, MONTHS, phoneMask, STATUS, todayIn, typingPhone, WEEKDAYS_SHORT } from '../../lib/format'
import { applyDocumentBrand } from '../../lib/theme'
import type { Slot } from '../../lib/types'
import { ThemeRoot } from '../../components/ThemeRoot'
import { Avatar, Badge, Button, cx, ErrorState, Input, Loading, Modal, Spinner, Textarea, useToast } from '../../components/ui'

type Step = 'service' | 'staff' | 'date' | 'details' | 'done'

export default function Booking() {
  const { slug } = useParams()
  const q = useQuery<any>({ queryKey: ['public', slug], queryFn: () => api.get(`/public/${slug}`) })
  useEffect(() => { if (q.data) applyDocumentBrand(`${q.data.name} — Agendamento online`, q.data.branding) }, [q.data])
  if (q.isLoading) return <div className="min-h-dvh bg-slate-50"><Loading /></div>
  if (q.error) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm text-center"><Building2 className="mx-auto mb-3 h-10 w-10 text-slate-400" /><p className="font-semibold text-slate-800">{(q.error as Error).message}</p></div>
      </div>
    )
  }
  return <ThemeRoot branding={q.data.branding} className="min-h-dvh"><BookingFlow t={q.data} slug={slug!} /></ThemeRoot>
}

function BookingFlow({ t, slug }: { t: any; slug: string }) {
  const toast = useToast()
  const qc = useQueryClient()
  const tz = t.timezone
  const b = t.branding
  const [step, setStep] = useState<Step>('service')
  const [serviceId, setServiceId] = useState('')
  const [staffId, setStaffId] = useState<string | null>(null)
  const [date, setDate] = useState('')
  const [slot, setSlot] = useState<Slot | null>(null)
  const [form, setForm] = useState({ name: t.client?.name ?? '', phone: t.client ? phoneMask(t.client.phone) : '', email: '', notes: '', createAccount: false, password: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ code: string; token: string; status: string } | null>(null)
  const [account, setAccount] = useState(false)

  const service = t.services.find((s: any) => s.id === serviceId)
  const staffForService = useMemo(() => t.staff.filter((s: any) => service?.staff_ids.includes(s.id)), [service, t.staff])
  const staff = t.staff.find((s: any) => s.id === (staffId ?? slot?.staffIds[0]))
  const byCategory = useMemo(() => {
    const m = new Map<string, any[]>()
    for (const s of t.services) m.set(s.category ?? 'Serviços', [...(m.get(s.category ?? 'Serviços') ?? []), s])
    return [...m]
  }, [t.services])

  function chooseService(id: string) {
    setServiceId(id); setSlot(null); setDate('')
    const s = t.services.find((x: any) => x.id === id)
    if (t.settings.allow_choose_staff && s.staff_ids.length > 1) setStep('staff')
    else { setStaffId(s.staff_ids.length === 1 ? s.staff_ids[0] : null); setStep('date') }
  }

  async function confirm() {
    setErrs({}); setBusy(true)
    try {
      const r = await api.post(`/public/${slug}/book`, {
        serviceId, staffId: staffId ?? slot!.staffIds[0] ?? null, startsAt: slot!.startsAt, name: form.name, phone: form.phone,
        email: form.email || null, notes: form.notes || null, ...(form.createAccount && !t.client ? { password: form.password } : {}),
      })
      setResult(r); setStep('done')
      qc.invalidateQueries({ queryKey: ['public', slug] }); qc.invalidateQueries({ queryKey: ['my-appointments', slug] })
    } catch (e) {
      const err = e as ApiError
      if (err.fields) setErrs(err.fields)
      if (err.status === 409) { toast.error(err.message); setSlot(null); setStep('date'); qc.invalidateQueries({ queryKey: ['pub-slots'] }) }
      else toast.fromError(e)
    } finally { setBusy(false) }
  }

  const back = () => setStep(step === 'details' ? 'date' : step === 'date' ? (t.settings.allow_choose_staff && service?.staff_ids.length > 1 ? 'staff' : 'service') : 'service')
  const stepIdx = { service: 0, staff: 1, date: 2, details: 3, done: 4 }[step]

  return (
    <div className="mx-auto min-h-dvh max-w-2xl pb-28">
      <header>
        <div className="h-36 bg-gradient-to-br from-brand to-brand2 sm:h-48 sm:rounded-b-brand"
          style={b.cover_url ? { backgroundImage: `url(${b.cover_url})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined} />
        <div className="-mt-10 px-4">
          <div className="flex items-end justify-between gap-3">
            {b.logo_url ? <img src={b.logo_url} alt={t.name} className="h-20 w-20 rounded-brand border-4 border-bg bg-surface object-contain shadow" />
              : <span className="flex h-20 w-20 items-center justify-center rounded-brand border-4 border-bg bg-brand text-white shadow"><Building2 className="h-8 w-8" /></span>}
            <Button variant="secondary" size="sm" onClick={() => setAccount(true)}><UserCircle2 className="h-4 w-4" />{t.client ? t.client.name.split(' ')[0] : 'Minha conta'}</Button>
          </div>
          <h1 className="mt-3 text-2xl font-bold">{t.name}</h1>
          {b.tagline && <p className="muted">{b.tagline}</p>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm muted">
            {t.address && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{t.address}</span>}
            {t.phone && <a href={`https://wa.me/${t.phone}`} className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{phoneMask(t.phone)}</a>}
          </div>
          {b.about && step === 'service' && <p className="mt-3 whitespace-pre-line text-sm">{b.about}</p>}
        </div>
      </header>

      {step !== 'done' && (
        <div className="mt-6 px-4">
          <div className="flex gap-1.5" aria-hidden>{[0, 1, 2, 3].map((i) => <div key={i} className={cx('h-1.5 flex-1 rounded-full transition', i <= stepIdx ? 'bg-brand' : 'bg-ink/10')} />)}</div>
          {step !== 'service' && <button onClick={back} className="mt-4 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ArrowLeft className="h-4 w-4" />Voltar</button>}
        </div>
      )}

      <main className="mt-4 px-4">
        {step === 'service' && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Escolha o serviço</h2>
            {!t.services.length && <p className="card p-6 text-center text-sm muted">Nenhum serviço disponível para agendamento online no momento.</p>}
            {byCategory.map(([cat, list]) => (
              <div key={cat} className="mb-5">
                {byCategory.length > 1 && <p className="mb-2 text-xs font-semibold uppercase tracking-wide muted">{cat}</p>}
                <div className="space-y-2">
                  {list.map((s: any) => (
                    <button key={s.id} onClick={() => chooseService(s.id)} className="card flex w-full items-center gap-3 p-3 text-left transition hover:border-brand hover:shadow-md">
                      {s.image_url && <img src={s.image_url} alt="" className="h-16 w-16 shrink-0 rounded-brand-sm object-cover" />}
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{s.name}</p>
                        {s.description && <p className="line-clamp-2 text-sm muted">{s.description}</p>}
                        <p className="mt-1 inline-flex items-center gap-1 text-xs muted"><Clock className="h-3.5 w-3.5" />{duration(s.duration_min)}</p>
                      </div>
                      <div className="shrink-0 text-right"><p className="font-bold text-brand">{money(s.price_cents)}</p><ChevronRight className="ml-auto mt-1 h-4 w-4 muted" /></div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {step === 'staff' && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Escolha o profissional</h2>
            <div className="space-y-2">
              <button onClick={() => { setStaffId(null); setStep('date') }} className="card flex w-full items-center gap-3 p-3 text-left hover:border-brand">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand/10 text-brand"><User className="h-5 w-5" /></span>
                <div><p className="font-semibold">Sem preferência</p><p className="text-sm muted">Primeiro profissional disponível</p></div>
              </button>
              {staffForService.map((s: any) => (
                <button key={s.id} onClick={() => { setStaffId(s.id); setStep('date') }} className="card flex w-full items-center gap-3 p-3 text-left hover:border-brand">
                  <Avatar name={s.name} src={s.photo_url} size={48} />
                  <div className="min-w-0"><p className="font-semibold">{s.name}</p>{s.specialty && <p className="text-sm muted">{s.specialty}</p>}{s.bio && <p className="line-clamp-2 text-xs muted">{s.bio}</p>}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 'date' && service && (
          <section>
            <Summary service={service} staff={staffId ? staff : null} />
            <h2 className="mb-3 mt-5 text-lg font-semibold">Escolha a data e o horário</h2>
            <Calendar slug={slug} tz={tz} serviceId={serviceId} staffId={staffId} value={date} onChange={(d) => { setDate(d); setSlot(null) }} />
            {date && <Slots slug={slug} serviceId={serviceId} staffId={staffId} date={date} value={slot} onChange={(s) => { setSlot(s); setStep('details') }} />}
          </section>
        )}

        {step === 'details' && slot && (
          <section>
            <Summary service={service} staff={staff} when={`${dateLabel(date)} às ${slot.time}`} />
            <h2 className="mb-3 mt-5 text-lg font-semibold">Seus dados</h2>
            <div className="card space-y-4 p-4">
              <Input label="Nome completo" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errs.name} autoComplete="name" disabled={!!t.client} />
              <Input label="WhatsApp" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: typingPhone(e.target.value) })} error={errs.phone} autoComplete="tel" disabled={!!t.client} placeholder="(00) 00000-0000" />
              <Input label="E-mail (opcional)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errs.email} autoComplete="email" />
              <Textarea label="Observações (opcional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
              {!t.client && (
                <div className="rounded-brand-sm bg-ink/[.04] p-3">
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1 accent-[rgb(var(--primary))]" checked={form.createAccount} onChange={(e) => setForm({ ...form, createAccount: e.target.checked })} />
                    <span><b>Criar uma conta (opcional)</b><br /><span className="muted">Para acompanhar e cancelar seus agendamentos depois.</span></span>
                  </label>
                  {form.createAccount && <Input className="mt-3" label="Crie uma senha" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errs.password} hint="Mínimo 8 caracteres com letras e números." autoComplete="new-password" />}
                </div>
              )}
              {t.settings.cancellation_policy && <p className="text-xs muted"><b>Política de cancelamento:</b> {t.settings.cancellation_policy}</p>}
            </div>
          </section>
        )}

        {step === 'done' && result && (
          <section className="py-6 text-center animate-fade-in">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600"><Check className="h-8 w-8" /></div>
            <h2 className="text-2xl font-bold">{result.status === 'confirmed' ? 'Agendamento confirmado!' : 'Agendamento recebido!'}</h2>
            <p className="mt-1 muted">{result.status === 'confirmed' ? 'Esperamos por você.' : 'A empresa vai confirmar seu horário em breve.'}</p>
            <div className="card mx-auto mt-6 max-w-sm p-4 text-left text-sm">
              <p className="font-semibold">{service.name}</p>
              <p className="muted">{dateLabel(date)} às {slot!.time}</p>
              {staff && <p className="muted">com {staff.name}</p>}
              <p className="mt-2">Código: <b className="font-mono">{result.code}</b></p>
            </div>
            <div className="mx-auto mt-6 flex max-w-sm flex-col gap-2">
              <Button variant="secondary" onClick={() => downloadIcs(t.name, service, slot!, t.address)}><CalendarPlus className="h-4 w-4" />Adicionar à minha agenda</Button>
              <Link to={`/empresa/${slug}/agendamento/${result.code}?t=${result.token}`} className="btn btn-secondary">Ver ou cancelar agendamento</Link>
              <Button variant="ghost" onClick={() => { setStep('service'); setServiceId(''); setSlot(null); setResult(null) }}>Fazer outro agendamento</Button>
            </div>
            <p className="mx-auto mt-4 max-w-sm text-xs muted">Guarde o link acima: ele permite consultar ou cancelar este agendamento.</p>
          </section>
        )}
      </main>

      {step === 'details' && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-ink/10 bg-surface/95 p-4 backdrop-blur" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <div className="min-w-0 text-sm"><p className="truncate font-semibold">{service?.name}</p><p className="muted">{money(service?.price_cents)}</p></div>
            <Button onClick={confirm} loading={busy} className="px-6 py-3">Confirmar agendamento</Button>
          </div>
        </div>
      )}
      <ClientAccount open={account} onClose={() => setAccount(false)} slug={slug} t={t} />
      <footer className="mt-10 text-center text-xs muted">Agendamento online por AgendaFlex</footer>
    </div>
  )
}

function Summary({ service, staff, when }: { service: any; staff?: any; when?: string }) {
  return (
    <div className="card flex items-center gap-3 p-3 text-sm">
      <CalendarCheck2 className="h-5 w-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{service.name} · {duration(service.duration_min)}</p>
        <p className="truncate muted">{staff ? `com ${staff.name}` : 'Profissional: sem preferência'}{when ? ` · ${when}` : ''}</p>
      </div>
      <b className="shrink-0 text-brand">{money(service.price_cents)}</b>
    </div>
  )
}

function Calendar({ slug, tz, serviceId, staffId, value, onChange }: { slug: string; tz: string; serviceId: string; staffId: string | null; value: string; onChange: (d: string) => void }) {
  const today = todayIn(tz)
  const [month, setMonth] = useState(today.slice(0, 7))
  const days = useQuery<string[]>({
    queryKey: ['pub-days', slug, serviceId, staffId, month],
    queryFn: () => api.get(`/public/${slug}/days${qs({ serviceId, staffId, month })}`),
  })
  useEffect(() => { if (!value && days.data?.length) onChange(days.data[0]) }, [days.data]) // eslint-disable-line
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const shift = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)) }
  const available = new Set(days.data ?? [])
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <button onClick={() => shift(-1)} disabled={month <= today.slice(0, 7)} className="rounded-full p-2 hover:bg-ink/5 disabled:opacity-30" aria-label="Mês anterior"><ChevronLeft className="h-5 w-5" /></button>
        <p className="font-semibold">{MONTHS[m - 1]} {y}</p>
        <button onClick={() => shift(1)} className="rounded-full p-2 hover:bg-ink/5" aria-label="Próximo mês"><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs muted">{WEEKDAYS_SHORT.map((d) => <span key={d}>{d}</span>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`
          const ok = available.has(d)
          return (
            <button key={d} disabled={!ok} onClick={() => onChange(d)}
              className={cx('aspect-square rounded-brand-sm text-sm font-medium transition',
                value === d ? 'bg-brand text-white shadow' : ok ? 'bg-brand/10 text-ink hover:bg-brand/20' : 'text-ink/25',
                d === today && value !== d && 'ring-1 ring-brand')}>{i + 1}</button>
          )
        })}
      </div>
      {days.isLoading && <div className="mt-3 flex justify-center"><Spinner /></div>}
      {days.data && !days.data.length && <p className="mt-3 text-center text-sm muted">Sem horários livres neste mês. Veja o próximo.</p>}
    </div>
  )
}

function Slots({ slug, serviceId, staffId, date, value, onChange }: { slug: string; serviceId: string; staffId: string | null; date: string; value: Slot | null; onChange: (s: Slot) => void }) {
  const q = useQuery<Slot[]>({ queryKey: ['pub-slots', slug, serviceId, staffId, date], queryFn: () => api.get(`/public/${slug}/availability${qs({ serviceId, staffId, date })}`) })
  const groups = [['Manhã', (h: number) => h < 12], ['Tarde', (h: number) => h >= 12 && h < 18], ['Noite', (h: number) => h >= 18]] as const
  return (
    <div className="mt-4">
      <p className="mb-2 text-sm font-semibold capitalize">{dateLabel(date)}</p>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} /> : !q.data?.length ? <p className="text-sm muted">Nenhum horário livre nesta data.</p> : (
        groups.map(([label, fn]) => {
          const list = q.data!.filter((s) => fn(Number(s.time.slice(0, 2))))
          if (!list.length) return null
          return (
            <div key={label} className="mb-3">
              <p className="mb-1.5 text-xs muted">{label}</p>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {list.map((s) => (
                  <button key={s.time} onClick={() => onChange(s)}
                    className={cx('rounded-brand-sm border py-2.5 text-sm font-medium transition', value?.time === s.time ? 'border-brand bg-brand text-white' : 'border-ink/15 bg-surface hover:border-brand')}>
                    {s.time}
                  </button>
                ))}
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}

function downloadIcs(company: string, service: any, slot: Slot, address?: string | null) {
  const start = new Date(slot.startsAt)
  const end = new Date(start.getTime() + service.duration_min * 60000)
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AgendaFlex//PT-BR', 'BEGIN:VEVENT', `UID:${f(start)}-${Math.random().toString(36).slice(2)}@agendaflex`,
    `DTSTAMP:${f(new Date())}`, `DTSTART:${f(start)}`, `DTEND:${f(end)}`, `SUMMARY:${service.name} — ${company}`, address ? `LOCATION:${address}` : '', 'END:VEVENT', 'END:VCALENDAR']
    .filter(Boolean).join('\r\n')
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }))
  const a = document.createElement('a'); a.href = url; a.download = 'agendamento.ics'; a.click(); URL.revokeObjectURL(url)
}

function ClientAccount({ open, onClose, slug, t }: { open: boolean; onClose: () => void; slug: string; t: any }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [f, setF] = useState({ name: '', phone: '', email: '', password: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const mine = useQuery<any>({ queryKey: ['my-appointments', slug], queryFn: () => api.get(`/public/${slug}/client/appointments`), enabled: open && !!t.client })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['public', slug] }); qc.invalidateQueries({ queryKey: ['my-appointments', slug] }) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErrs({}); setBusy(true)
    try { await api.post(`/public/${slug}/client/${mode}`, f); refresh(); toast.success(mode === 'login' ? 'Bem-vindo(a)!' : 'Conta criada.') }
    catch (err) { const e2 = err as ApiError; if (e2.fields) setErrs(e2.fields); toast.fromError(err) } finally { setBusy(false) }
  }
  async function logout() { await api.post(`/public/${slug}/client/logout`); refresh() }
  async function cancel(code: string) {
    try { await api.post(`/public/${slug}/client/appointments/${code}/cancel`); toast.success('Agendamento cancelado.'); refresh() } catch (e) { toast.fromError(e) }
  }
  return (
    <Modal open={open} onClose={onClose} title={t.client ? 'Meus agendamentos' : mode === 'login' ? 'Entrar' : 'Criar conta'}>
      {t.client ? (
        <div>
          {mine.isLoading ? <Loading /> : !mine.data?.appointments.length ? <p className="text-sm muted">Você ainda não tem agendamentos.</p> : (
            <ul className="divide-y divide-ink/5">
              {mine.data.appointments.map((a: any) => (
                <li key={a.code} className="flex items-center justify-between gap-2 py-3 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium">{a.service_name}</p><p className="text-xs muted">{fmtDateTime(a.starts_at, t.timezone)} · {a.staff_name}</p></div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge className={STATUS[a.status].cls}>{STATUS[a.status].label}</Badge>
                    {['scheduled', 'confirmed'].includes(a.status) && new Date(a.starts_at) > new Date() && t.settings.allow_client_cancel &&
                      <button className="text-xs text-red-600" onClick={() => cancel(a.code)}>Cancelar</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" className="mt-4" onClick={logout}>Sair da conta</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {mode === 'register' && <Input label="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} />}
          <Input label="WhatsApp" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: typingPhone(e.target.value) })} error={errs.phone} />
          <Input label="Senha" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} error={errs.password} />
          <Button type="submit" className="w-full" loading={busy}>{mode === 'login' ? 'Entrar' : 'Criar conta'}</Button>
          <p className="text-center text-sm">
            {mode === 'login' ? <>Não tem conta? <button type="button" className="text-brand" onClick={() => setMode('register')}>Criar conta</button></>
              : <>Já tem conta? <button type="button" className="text-brand" onClick={() => setMode('login')}>Entrar</button></>}
          </p>
          <p className="text-center text-xs muted">A conta é opcional — você pode agendar sem ela.</p>
        </form>
      )}
    </Modal>
  )
}
