import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check, CheckCheck, CircleDollarSign, MessageCircle, Phone, UserX, XCircle } from 'lucide-react'
import { api } from '../../../lib/api'
import { useSession } from '../../../lib/auth'
import { fmtLongDate, fmtTime, money, phoneMask, STATUS, fmtDateTime } from '../../../lib/format'
import type { Appointment } from '../../../lib/types'
import { Badge, Button, ConfirmDialog, ErrorState, Loading, Modal, MoneyInput, SaveStatus, Select, Textarea, useToast } from '../../../components/ui'

const METHODS: Record<string, string> = { pix: 'Pix', cash: 'Dinheiro', credit: 'Cartão de crédito', debit: 'Cartão de débito', transfer: 'Transferência', other: 'Outro' }
const EVENTS: Record<string, string> = { confirmation: 'Confirmação', reminder: 'Lembrete', reschedule: 'Reagendamento', cancellation: 'Cancelamento', thanks: 'Agradecimento' }

export default function AppointmentDetails({ id, onClose, onReschedule }: { id: string | null; onClose: () => void; onReschedule: (a: Appointment) => void }) {
  const { tz, can, feature } = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery<any>({ queryKey: ['appointment', id], queryFn: () => api.get(`/app/appointments/${id}`), enabled: !!id })
  const [busy, setBusy] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [noteState, setNoteState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [pay, setPay] = useState<{ amount: number; method: string } | null>(null)
  const loadedFor = useRef<string | null>(null)

  useEffect(() => {
    if (q.data && loadedFor.current !== q.data.id) { setNotes(q.data.notes ?? ''); setNoteState('idle'); loadedFor.current = q.data.id }
  }, [q.data])

  // Salvamento automático das observações (debounce)
  useEffect(() => {
    if (!q.data || notes === (q.data.notes ?? '') || !can('appointments.manage')) return
    setNoteState('dirty')
    const t = setTimeout(async () => {
      setNoteState('saving')
      try { await api.patch(`/app/appointments/${id}`, { notes: notes || null }); setNoteState('saved'); qc.invalidateQueries({ queryKey: ['appointments'] }) }
      catch { setNoteState('error') }
    }, 800)
    return () => clearTimeout(t)
  }, [notes]) // eslint-disable-line

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['appointment', id] }); qc.invalidateQueries({ queryKey: ['appointments'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] }); qc.invalidateQueries({ queryKey: ['slots'] })
  }
  async function setStatus(status: string, r?: string) {
    setBusy(status)
    try {
      await api.post(`/app/appointments/${id}/status`, { status, reason: r || null })
      toast.success(`Agendamento ${STATUS[status].label.toLowerCase()}.`); refresh(); setCancelOpen(false)
    } catch (e) { toast.fromError(e) } finally { setBusy('') }
  }
  async function whatsapp(event: string) {
    try { const r = await api.get(`/app/appointments/${id}/whatsapp-link?event=${event}`); window.open(r.url, '_blank', 'noopener') } catch (e) { toast.fromError(e) }
  }
  async function registerPayment() {
    if (!pay) return
    setBusy('pay')
    try {
      await api.post('/app/finance/payments', { appointment_id: id, description: `${a.service_name} — ${a.client_name}`, amount_cents: pay.amount, method: pay.method, status: 'paid' })
      toast.success('Pagamento registrado.'); setPay(null); refresh()
    } catch (e) { toast.fromError(e) } finally { setBusy('') }
  }

  const a = q.data
  const active = a && ['scheduled', 'confirmed'].includes(a.status)
  const manage = can('appointments.manage')
  return (
    <Modal open={!!id} onClose={onClose} size="md" title={a ? `Agendamento #${a.code}` : 'Agendamento'}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : a && (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-lg font-semibold">{a.service_name}</p>
              <p className="text-sm capitalize muted">{fmtLongDate(a.starts_at, tz)} · {fmtTime(a.starts_at, tz)}–{fmtTime(a.ends_at, tz)}</p>
              <p className="mt-1 flex items-center gap-2 text-sm"><span className="h-2.5 w-2.5 rounded-full" style={{ background: a.staff_color }} />{a.staff_name}</p>
            </div>
            <Badge className={STATUS[a.status].cls}>{STATUS[a.status].label}</Badge>
          </div>

          <div className="rounded-brand-sm bg-ink/[.04] p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {can('clients.view') ? <Link to={`/app/clientes/${a.client_id}`} className="font-semibold text-brand">{a.client_name}</Link> : <span className="font-semibold">{a.client_name}</span>}
              <a href={`tel:+${a.client_phone}`} className="inline-flex items-center gap-1 muted"><Phone className="h-3.5 w-3.5" />{phoneMask(a.client_phone)}</a>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs muted">
              <span>Valor: <b className="text-ink">{money(a.price_cents)}</b></span>
              {feature('finance') && <span>Pago: <b className="text-ink">{money(a.paid_cents)}</b></span>}
              <span>Origem: {a.source === 'public' ? 'Página online' : 'Painel'}</span>
              {a.recurrence_group && <span>Recorrente</span>}
            </div>
            {a.cancel_reason && <p className="mt-2 text-xs text-red-600">Motivo do cancelamento: {a.cancel_reason}</p>}
          </div>

          {manage && active && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {a.status === 'scheduled' && <Button variant="secondary" onClick={() => setStatus('confirmed')} loading={busy === 'confirmed'}><Check className="h-4 w-4" />Confirmar</Button>}
              <Button variant="secondary" onClick={() => setStatus('completed')} loading={busy === 'completed'}><CheckCheck className="h-4 w-4 text-emerald-600" />Concluir</Button>
              <Button variant="secondary" onClick={() => onReschedule(a)}><CalendarClock className="h-4 w-4" />Reagendar</Button>
              <Button variant="secondary" onClick={() => setStatus('no_show')} loading={busy === 'no_show'}><UserX className="h-4 w-4" />Falta</Button>
              <Button variant="secondary" onClick={() => setCancelOpen(true)} className="text-red-600"><XCircle className="h-4 w-4" />Cancelar</Button>
            </div>
          )}
          {manage && ['completed', 'no_show'].includes(a.status) && (
            <Button variant="ghost" size="sm" onClick={() => setStatus('confirmed')} loading={busy === 'confirmed'}>Desfazer (voltar para confirmado)</Button>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between"><span className="label mb-0">Observações</span><SaveStatus state={noteState} /></div>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!manage} placeholder="Anotações internas (salvas automaticamente)" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Enviar mensagem pelo WhatsApp" value="" onChange={(e) => e.target.value && whatsapp(e.target.value)} className="min-w-[230px] flex-1">
              <option value="">💬 Enviar mensagem pelo WhatsApp...</option>
              {Object.entries(EVENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <MessageCircle className="hidden h-4 w-4 text-emerald-600 sm:block" />
          </div>
          <p className="-mt-3 text-xs muted">Abre o WhatsApp com a mensagem do modelo preenchida (envio manual pelo wa.me).</p>

          {feature('finance') && can('finance.manage') && a.status !== 'canceled' && (
            <div className="rounded-brand-sm border border-ink/10 p-3">
              {!pay ? (
                <Button variant="secondary" size="sm" onClick={() => setPay({ amount: Math.max(0, a.price_cents - a.paid_cents), method: 'pix' })}>
                  <CircleDollarSign className="h-4 w-4" />Registrar pagamento
                </Button>
              ) : (
                <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                  <MoneyInput label="Valor" value={pay.amount} onChange={(v) => setPay({ ...pay, amount: v })} />
                  <Select label="Forma" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                    {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                  <div className="flex gap-2"><Button variant="ghost" onClick={() => setPay(null)}>Voltar</Button><Button onClick={registerPayment} loading={busy === 'pay'}>Salvar</Button></div>
                </div>
              )}
              {a.payments?.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs">
                  {a.payments.map((p: any) => <li key={p.id} className="flex justify-between"><span>{METHODS[p.method]} · {p.paid_at ? fmtDateTime(p.paid_at, tz) : 'pendente'}</span><b>{money(p.amount_cents)}</b></li>)}
                </ul>
              )}
            </div>
          )}

          {a.notifications?.length > 0 && (
            <div>
              <p className="label">Notificações automáticas</p>
              <ul className="space-y-1 text-xs">
                {a.notifications.map((n: any) => (
                  <li key={n.id} className="flex justify-between gap-2">
                    <span>{EVENTS[n.event] ?? n.event} · {fmtDateTime(n.created_at, tz)}</span>
                    <span className={n.status === 'sent' ? 'text-emerald-600' : n.status === 'failed' ? 'text-red-600' : 'muted'} title={n.error ?? ''}>
                      {n.status === 'sent' ? 'Enviada' : n.status === 'failed' ? 'Falhou' : 'Não enviada'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog open={cancelOpen} onClose={() => setCancelOpen(false)} onConfirm={() => setStatus('canceled', reason)} danger loading={busy === 'canceled'}
        title="Cancelar agendamento" confirmLabel="Cancelar agendamento" text="O horário será liberado na agenda. O cliente será avisado se as notificações estiverem ativas.">
        <Textarea label="Motivo (opcional)" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
      </ConfirmDialog>
    </Modal>
  )
}
