import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CalendarPlus, Cake, Mail, MessageCircle, Pencil, Phone, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { fmtDate, fmtDateTime, money, phoneMask, STATUS } from '../../lib/format'
import type { Appointment } from '../../lib/types'
import { Avatar, Badge, Button, Card, ConfirmDialog, Empty, ErrorState, Loading, StatCard, useToast } from '../../components/ui'
import { CLIENT_STATUS, ClientForm } from './Clients'
import AppointmentForm from './agenda/AppointmentForm'
import AppointmentDetails from './agenda/AppointmentDetails'
import { CalendarCheck2, DollarSign, Repeat, XCircle } from 'lucide-react'

export default function ClientDetail() {
  const { id } = useParams()
  const { tz, can } = useSession()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery<any>({ queryKey: ['client', id], queryFn: () => api.get(`/app/clients/${id}`) })
  const [edit, setEdit] = useState(false)
  const [del, setDel] = useState(false)
  const [book, setBook] = useState<{ open: boolean; reschedule?: Appointment | null }>({ open: false })
  const [detail, setDetail] = useState<string | null>(null)
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const c = q.data
  const canceled = c.history.filter((h: Appointment) => h.status === 'canceled').length

  async function remove() {
    try {
      const r = await api.del(`/app/clients/${id}`)
      toast.success(r.deleted ? 'Cliente excluído.' : 'Cliente possui histórico e foi marcado como inativo.')
      qc.invalidateQueries({ queryKey: ['clients'] }); nav('/app/clientes')
    } catch (e) { toast.fromError(e) }
  }

  return (
    <div>
      <Link to="/app/clientes" className="mb-4 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ArrowLeft className="h-4 w-4" />Clientes</Link>
      <Card className="mb-6 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar name={c.name} size={56} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h1 className="truncate text-xl font-bold">{c.name}</h1><Badge className={CLIENT_STATUS[c.status].cls}>{CLIENT_STATUS[c.status].label}</Badge>{c.has_account && <Badge className="bg-brand/10 text-brand">Conta online</Badge>}</div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm muted">
                <a href={`tel:+${c.phone}`} className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{phoneMask(c.phone)}</a>
                <a href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-600"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>
                {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5" />{c.email}</a>}
                {c.birth_date && <span className="inline-flex items-center gap-1"><Cake className="h-3.5 w-3.5" />{c.birth_date.split('-').reverse().join('/')}</span>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('appointments.manage') && <Button onClick={() => setBook({ open: true })}><CalendarPlus className="h-4 w-4" />Agendar</Button>}
            {can('clients.manage') && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" />Editar</Button>}
            {can('clients.manage') && <Button variant="ghost" onClick={() => setDel(true)} aria-label="Excluir"><Trash2 className="h-4 w-4 text-red-500" /></Button>}
          </div>
        </div>
        {c.notes && <p className="mt-4 whitespace-pre-wrap rounded-brand-sm bg-ink/[.04] p-3 text-sm">{c.notes}</p>}
      </Card>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Atendimentos concluídos" value={c.completed_count} icon={<CalendarCheck2 className="h-5 w-5" />} tone="green" />
        <StatCard label="Valor total gasto" value={money(c.total_spent_cents)} icon={<DollarSign className="h-5 w-5" />} hint="pagamentos registrados" />
        <StatCard label="Último atendimento" value={c.last_visit ? fmtDate(c.last_visit, tz) : '—'} icon={<Repeat className="h-5 w-5" />} tone="sky" hint={c.next_visit ? `Próximo: ${fmtDate(c.next_visit, tz)}` : undefined} />
        <StatCard label="Cancelamentos" value={canceled} icon={<XCircle className="h-5 w-5" />} tone="red" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <p className="border-b border-ink/10 px-4 py-3 font-semibold">Histórico de agendamentos</p>
          {!c.history.length ? <Empty title="Sem agendamentos" /> : (
            <ul className="divide-y divide-ink/5">
              {c.history.map((a: Appointment) => (
                <li key={a.id}>
                  <button onClick={() => setDetail(a.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-ink/[.03]">
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{a.service_name}</p><p className="text-xs muted">{fmtDateTime(a.starts_at, tz)} · {a.staff_name}</p></div>
                    <span className="hidden text-sm sm:block">{money(a.price_cents)}</span>
                    <Badge className={STATUS[a.status].cls}>{STATUS[a.status].label}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="h-fit p-4">
          <p className="mb-3 font-semibold">Serviços realizados</p>
          {!c.services.length ? <p className="text-sm muted">Nenhum serviço concluído ainda.</p> : (
            <ul className="space-y-2">{c.services.map((s: any) => <li key={s.name} className="flex justify-between text-sm"><span>{s.name}</span><b>{s.times}×</b></li>)}</ul>
          )}
          <p className="mt-4 text-xs muted">Cliente desde {fmtDate(c.created_at, tz)}</p>
        </Card>
      </div>

      {edit && <ClientForm value={c} onClose={() => setEdit(false)} />}
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={remove} danger title="Excluir cliente" confirmLabel="Excluir"
        text="Clientes com histórico de agendamentos não são apagados: eles são marcados como inativos para preservar os registros." />
      <AppointmentForm open={book.open} reschedule={book.reschedule} initial={{ clientId: c.id, clientName: c.name }} onClose={() => { setBook({ open: false }); q.refetch() }} />
      <AppointmentDetails id={detail} onClose={() => { setDetail(null); q.refetch() }} onReschedule={(a) => { setDetail(null); setBook({ open: true, reschedule: a }) }} />
    </div>
  )
}
