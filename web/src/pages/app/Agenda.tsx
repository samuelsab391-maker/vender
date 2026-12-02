import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { useStaff } from '../../lib/queries'
import {
  addDays, dateLabel, fmtDateTime, fmtTime, money, shortDate, startOfWeek, STATUS, todayIn, WEEKDAYS_SHORT, zonedParts, zonedToUtc,
} from '../../lib/format'
import type { Appointment } from '../../lib/types'
import { Badge, Button, Card, cx, Empty, ErrorState, IconButton, Input, Loading, Modal, PageHeader, Select, Tabs, useToast } from '../../components/ui'
import AppointmentForm from './agenda/AppointmentForm'
import AppointmentDetails from './agenda/AppointmentDetails'

type View = 'day' | 'week' | 'list'
const HOUR_PX = 64

export default function Agenda() {
  const { me, tz, can } = useSession()
  const [sp, setSp] = useSearchParams()
  const staffQ = useStaff()
  const [date, setDate] = useState(todayIn(tz))
  const [view, setView] = useState<View>(() => (window.innerWidth < 768 ? 'list' : 'day'))
  const [staffFilter, setStaffFilter] = useState('')
  const [form, setForm] = useState<{ open: boolean; initial?: any; reschedule?: Appointment | null }>({ open: sp.get('novo') === '1' })
  const [detail, setDetail] = useState<string | null>(null)
  const [blocksOpen, setBlocksOpen] = useState(false)
  useEffect(() => { if (sp.get('novo')) { sp.delete('novo'); setSp(sp, { replace: true }) } }, []) // eslint-disable-line

  const range = useMemo(() => {
    if (view === 'day') return { from: date, days: 1 }
    if (view === 'week') return { from: startOfWeek(date), days: 7 }
    return { from: date, days: 14 }
  }, [view, date])
  const fromIso = zonedToUtc(range.from, '00:00', tz)
  const toIso = zonedToUtc(addDays(range.from, range.days), '00:00', tz)

  const apptsQ = useQuery<Appointment[]>({
    queryKey: ['appointments', fromIso, toIso, staffFilter],
    queryFn: () => api.get(`/app/appointments${qs({ from: fromIso, to: toIso, staffId: staffFilter })}`),
    refetchInterval: 60_000,
  })
  const blocksQ = useQuery<any[]>({ queryKey: ['blocks', fromIso, toIso], queryFn: () => api.get(`/app/staff/blocks/list${qs({ from: fromIso, to: toIso })}`) })

  const allStaff = (staffQ.data ?? []).filter((s) => s.active)
  const visibleStaff = can('appointments.view_all')
    ? allStaff.filter((s) => !staffFilter || s.id === staffFilter)
    : allStaff.filter((s) => s.id === me.user.staffId)

  const step = view === 'day' ? 1 : view === 'week' ? 7 : 14
  const hours = me.tenant.settings.hours
  const allIntervals = Object.values(hours).flat()
  const minH = allIntervals.length ? Math.min(...allIntervals.map((i) => Number(i.start.slice(0, 2)))) : 8
  const maxH = allIntervals.length ? Math.max(...allIntervals.map((i) => Math.ceil(Number(i.end.slice(0, 2)) + Number(i.end.slice(3)) / 60))) : 20
  const startH = Math.max(0, Math.min(minH, 8) - 0)
  const endH = Math.min(24, Math.max(maxH, startH + 8))

  const appts = (apptsQ.data ?? []).filter((a) => a.status !== 'canceled' || view === 'list')
  const newAt = (d: string, time?: string, staffId?: string) => setForm({ open: true, initial: { date: d, time, staffId } })

  return (
    <div>
      <PageHeader title="Agenda" subtitle={view === 'day' ? dateLabel(date) : view === 'week' ? `Semana de ${shortDate(range.from)} a ${shortDate(addDays(range.from, 6))}` : `Próximos 14 dias a partir de ${shortDate(date)}`}
        actions={<>
          <Button variant="secondary" onClick={() => setBlocksOpen(true)}><Ban className="h-4 w-4" />Bloquear horário</Button>
          {can('appointments.manage') && <Button onClick={() => newAt(date)}><Plus className="h-4 w-4" />Novo agendamento</Button>}
        </>} />

      <Card className="mb-4 flex flex-col gap-3 p-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <IconButton label="Anterior" onClick={() => setDate(addDays(date, -step))}><ChevronLeft className="h-5 w-5" /></IconButton>
          <Button variant="secondary" size="sm" onClick={() => setDate(todayIn(tz))}>Hoje</Button>
          <IconButton label="Próximo" onClick={() => setDate(addDays(date, step))}><ChevronRight className="h-5 w-5" /></IconButton>
          <input type="date" className="input w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Ir para data" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can('appointments.view_all') && allStaff.length > 1 && (
            <select className="input w-auto" value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} aria-label="Filtrar profissional">
              <option value="">Todos os profissionais</option>
              {allStaff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <Tabs value={view} onChange={setView} tabs={[{ value: 'day', label: 'Dia' }, { value: 'week', label: 'Semana' }, { value: 'list', label: 'Lista' }]} />
        </div>
      </Card>

      {apptsQ.isLoading || staffQ.isLoading ? <Loading /> : apptsQ.error ? <ErrorState error={apptsQ.error} onRetry={() => apptsQ.refetch()} /> : (
        view === 'list' ? (
          <ListView appts={apptsQ.data ?? []} from={range.from} days={range.days} tz={tz} onOpen={setDetail} />
        ) : (
          <Card className="overflow-hidden">
            <div className="scroll-thin overflow-x-auto">
              <Grid
                columns={view === 'day'
                  ? visibleStaff.map((s) => ({ key: s.id, label: s.name, color: s.color, date, staffId: s.id }))
                  : Array.from({ length: 7 }, (_, i) => { const d = addDays(range.from, i); return { key: d, label: `${WEEKDAYS_SHORT[i]} ${shortDate(d)}`, date: d, today: d === todayIn(tz) } })}
                appts={appts} blocks={blocksQ.data ?? []} tz={tz} startH={startH} endH={endH} view={view}
                onOpen={setDetail} onEmpty={can('appointments.manage') ? newAt : undefined} />
            </div>
            {view === 'day' && !visibleStaff.length && <Empty title="Nenhum profissional ativo" text="Cadastre profissionais em Equipe e horários." />}
          </Card>
        )
      )}

      <AppointmentForm open={form.open} initial={form.initial} reschedule={form.reschedule} onClose={() => setForm({ open: false })} />
      <AppointmentDetails id={detail} onClose={() => setDetail(null)} onReschedule={(a) => { setDetail(null); setForm({ open: true, reschedule: a }) }} />
      <BlocksModal open={blocksOpen} onClose={() => setBlocksOpen(false)} date={date} />
    </div>
  )
}

type Col = { key: string; label: string; color?: string; date: string; staffId?: string; today?: boolean }

function Grid({ columns, appts, blocks, tz, startH, endH, view, onOpen, onEmpty }: {
  columns: Col[]; appts: Appointment[]; blocks: any[]; tz: string; startH: number; endH: number; view: View
  onOpen: (id: string) => void; onEmpty?: (date: string, time?: string, staffId?: string) => void
}) {
  const height = (endH - startH) * HOUR_PX
  const toY = (iso: string) => {
    const p = zonedParts(new Date(iso), tz)
    return ((p.minutes - startH * 60) / 60) * HOUR_PX
  }
  const now = zonedParts(new Date(), tz)
  return (
    <div className="flex" style={{ minWidth: Math.max(columns.length * (view === 'day' ? 180 : 130) + 56, 300) }}>
      <div className="w-14 shrink-0 border-r border-ink/10">
        <div className="h-11 border-b border-ink/10" />
        <div className="relative" style={{ height }}>
          {Array.from({ length: endH - startH }, (_, i) => (
            <span key={i} className="absolute right-2 -translate-y-1/2 text-[11px] muted" style={{ top: i * HOUR_PX }}>{i ? `${String(startH + i).padStart(2, '0')}:00` : ''}</span>
          ))}
        </div>
      </div>
      {columns.map((col) => {
        const items = appts.filter((a) => zonedParts(new Date(a.starts_at), tz).date === col.date && (!col.staffId || a.staff_id === col.staffId))
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        // distribui atendimentos sobrepostos (de profissionais diferentes) em faixas lado a lado
        const lanes: string[] = []
        const laneOf = new Map<string, number>()
        for (const a of items) {
          let l = lanes.findIndex((end) => end <= a.starts_at)
          if (l === -1) { lanes.push(a.ends_at); l = lanes.length - 1 } else lanes[l] = a.ends_at
          laneOf.set(a.id, l)
        }
        const nLanes = Math.max(1, lanes.length)
        const colBlocks = blocks.filter((b) => (!b.staff_id || !col.staffId || b.staff_id === col.staffId)
          && zonedParts(new Date(b.starts_at), tz).date <= col.date && zonedParts(new Date(b.ends_at), tz).date >= col.date)
        return (
          <div key={col.key} className="min-w-0 flex-1 border-r border-ink/10 last:border-r-0">
            <div className={cx('sticky top-0 flex h-11 items-center justify-center gap-2 border-b border-ink/10 px-2 text-sm font-medium', col.today && 'text-brand')}>
              {col.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: col.color }} />}
              <span className="truncate">{col.label}</span>
            </div>
            <div className="relative" style={{ height }}
              onClick={(e) => {
                if (!onEmpty || e.target !== e.currentTarget) return
                const y = e.nativeEvent.offsetY
                const mins = Math.floor((startH * 60 + (y / HOUR_PX) * 60) / 15) * 15
                onEmpty(col.date, `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`, col.staffId)
              }}>
              {Array.from({ length: endH - startH }, (_, i) => (
                <div key={i} className="pointer-events-none absolute inset-x-0 border-t border-ink/[.06]" style={{ top: i * HOUR_PX }} />
              ))}
              {col.date === now.date && now.minutes >= startH * 60 && now.minutes <= endH * 60 && (
                <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: ((now.minutes - startH * 60) / 60) * HOUR_PX }} />
              )}
              {colBlocks.map((b) => {
                const top = Math.max(0, zonedParts(new Date(b.starts_at), tz).date < col.date ? 0 : toY(b.starts_at))
                const bottom = zonedParts(new Date(b.ends_at), tz).date > col.date ? height : Math.min(height, toY(b.ends_at))
                if (bottom <= top) return null
                return (
                  <div key={b.id} title={b.reason ?? 'Bloqueado'} className="pointer-events-none absolute inset-x-0 overflow-hidden bg-ink/[.07] px-2 py-1 text-[11px] muted"
                    style={{ top, height: bottom - top, backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 6px, rgb(var(--text) / .06) 6px 12px)' }}>
                    {b.reason || 'Bloqueado'}{!b.staff_id && ' (empresa)'}
                  </div>
                )
              })}
              {items.map((a) => {
                const top = toY(a.starts_at)
                const h = Math.max(22, toY(a.ends_at) - top - 2)
                const lane = laneOf.get(a.id)!
                return (
                  <button key={a.id} onClick={() => onOpen(a.id)} title={`${a.client_name} — ${a.service_name}`}
                    className={cx('absolute overflow-hidden rounded-md border-l-4 px-2 py-1 text-left text-xs shadow-sm transition hover:z-20 hover:shadow-md',
                      a.status === 'completed' && 'opacity-70', a.status === 'no_show' && 'opacity-50 line-through')}
                    style={{ top, height: h, left: `calc(${(lane / nLanes) * 100}% + 2px)`, width: `calc(${100 / nLanes}% - 4px)`, borderColor: a.staff_color, background: `${a.staff_color}22` }}>
                    <p className="truncate font-semibold">{fmtTime(a.starts_at, tz)} {a.client_name}</p>
                    {h > 34 && <p className="truncate muted">{a.service_name}{view === 'week' ? ` · ${a.staff_name}` : ''}</p>}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ListView({ appts, from, days, tz, onOpen }: { appts: Appointment[]; from: string; days: number; tz: string; onOpen: (id: string) => void }) {
  const groups = Array.from({ length: days }, (_, i) => addDays(from, i))
    .map((d) => ({ d, items: appts.filter((a) => zonedParts(new Date(a.starts_at), tz).date === d) }))
    .filter((g) => g.items.length)
  if (!groups.length) return <Card><Empty title="Nenhum agendamento no período" text="Use “Novo agendamento” ou compartilhe sua página de agendamento online." /></Card>
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <Card key={g.d} className="overflow-hidden">
          <p className="border-b border-ink/10 bg-ink/[.03] px-4 py-2 text-sm font-semibold">{dateLabel(g.d)}</p>
          <ul className="divide-y divide-ink/5">
            {g.items.map((a) => (
              <li key={a.id}>
                <button onClick={() => onOpen(a.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-ink/[.03]">
                  <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: a.staff_color }} />
                  <div className="w-12 shrink-0"><p className="text-sm font-bold">{fmtTime(a.starts_at, tz)}</p><p className="text-[11px] muted">{fmtTime(a.ends_at, tz)}</p></div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.client_name}</p>
                    <p className="truncate text-xs muted">{a.service_name} · {a.staff_name}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge className={STATUS[a.status].cls}>{STATUS[a.status].label}</Badge>
                    <span className="hidden text-xs muted sm:block">{money(a.price_cents)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  )
}

function BlocksModal({ open, onClose, date }: { open: boolean; onClose: () => void; date: string }) {
  const { me, tz, can } = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const staff = (useStaff().data ?? []).filter((s) => s.active)
  const manageAll = can('staff.manage')
  const [f, setF] = useState({ staff_id: manageAll ? '' : me.user.staffId ?? '', date, start: '12:00', end: '13:00', endDate: date, reason: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) setF((x) => ({ ...x, date, endDate: date })) }, [open, date])
  const fromIso = zonedToUtc(todayIn(tz), '00:00', tz)
  const list = useQuery<any[]>({ queryKey: ['blocks', 'upcoming'], queryFn: () => api.get(`/app/staff/blocks/list${qs({ from: fromIso })}`), enabled: open })

  async function save() {
    setBusy(true)
    try {
      await api.post('/app/staff/blocks', {
        staff_id: f.staff_id || null, starts_at: zonedToUtc(f.date, f.start, tz), ends_at: zonedToUtc(f.endDate, f.end, tz), reason: f.reason || null,
      })
      toast.success('Horário bloqueado.'); qc.invalidateQueries({ queryKey: ['blocks'] }); qc.invalidateQueries({ queryKey: ['slots'] })
    } catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  async function remove(id: string) {
    try { await api.del(`/app/staff/blocks/${id}`); qc.invalidateQueries({ queryKey: ['blocks'] }); toast.success('Bloqueio removido.') } catch (e) { toast.fromError(e) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Bloqueios de horário" size="lg">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Profissional" value={f.staff_id} onChange={(e) => setF({ ...f, staff_id: e.target.value })} disabled={!manageAll}>
          {manageAll && <option value="">Empresa toda</option>}
          {staff.filter((s) => manageAll || s.id === me.user.staffId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Input label="Motivo" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Ex.: Almoço, consulta, folga" />
        <div className="grid grid-cols-2 gap-2"><Input label="Início" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} /><Input label="Hora" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-2"><Input label="Fim" type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /><Input label="Hora" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
      </div>
      <div className="mt-3 flex justify-end"><Button onClick={save} loading={busy}>Bloquear</Button></div>
      <p className="mb-2 mt-6 text-sm font-semibold">Próximos bloqueios</p>
      {list.isLoading ? <Loading /> : !list.data?.length ? <p className="text-sm muted">Nenhum bloqueio futuro.</p> : (
        <ul className="divide-y divide-ink/5 rounded-brand-sm border border-ink/10">
          {list.data.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <div className="min-w-0"><p className="truncate font-medium">{b.staff_name ?? 'Empresa toda'} — {b.reason || 'Bloqueado'}</p><p className="text-xs muted">{fmtDateTime(b.starts_at, tz)} até {fmtDateTime(b.ends_at, tz)}</p></div>
              {(manageAll || b.staff_id === me.user.staffId) && <IconButton label="Remover bloqueio" onClick={() => remove(b.id)}><Trash2 className="h-4 w-4 text-red-500" /></IconButton>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
