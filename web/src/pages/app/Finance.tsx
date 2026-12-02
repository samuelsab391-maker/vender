import { useLayoutEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownCircle, ArrowUpCircle, Clock, Pencil, Plus, Scale, Trash2, Wallet } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { addDays, fmtDateTime, money, shortDate, todayIn, zonedToUtc } from '../../lib/format'
import { BarsChart, ChartCard } from '../../components/charts'
import {
  Badge, Button, Card, ConfirmDialog, Empty, ErrorState, IconButton, Input, Loading, Modal, MoneyInput, PageHeader, Select, StatCard, Tabs, Toggle, useToast,
} from '../../components/ui'

export const METHODS: Record<string, string> = { pix: 'Pix', cash: 'Dinheiro', credit: 'Cartão de crédito', debit: 'Cartão de débito', transfer: 'Transferência', other: 'Outro' }
const PSTATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Recebido', cls: 'bg-emerald-500/15 text-emerald-600' },
  pending: { label: 'Pendente', cls: 'bg-amber-500/15 text-amber-600' },
  refunded: { label: 'Estornado', cls: 'bg-zinc-500/15 text-zinc-500' },
}

export default function Finance() {
  const { tz, can } = useSession()
  const today = todayIn(tz)
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const [tab, setTab] = useState<'pagamentos' | 'despesas'>('pagamentos')
  const [payment, setPayment] = useState<any>(null)
  const [expense, setExpense] = useState<any>(null)
  const summary = useQuery<any>({ queryKey: ['finance-summary', from, to], queryFn: () => api.get(`/app/finance/summary${qs({ from, to })}`) })
  const payments = useQuery<any[]>({ queryKey: ['payments', from, to], queryFn: () => api.get(`/app/finance/payments${qs({ from, to })}`) })
  const pending = useQuery<any[]>({ queryKey: ['payments', 'pending'], queryFn: () => api.get('/app/finance/payments?status=pending') })
  const expenses = useQuery<any[]>({ queryKey: ['expenses', from, to], queryFn: () => api.get(`/app/finance/expenses${qs({ from, to })}`) })
  const manage = can('finance.manage')
  const s = summary.data
  const presets: [string, () => void][] = [
    ['Hoje', () => { setFrom(today); setTo(today) }],
    ['7 dias', () => { setFrom(addDays(today, -6)); setTo(today) }],
    ['Este mês', () => { setFrom(today.slice(0, 8) + '01'); setTo(today) }],
    ['30 dias', () => { setFrom(addDays(today, -29)); setTo(today) }],
  ]

  return (
    <div>
      <PageHeader title="Financeiro" subtitle="Recebimentos, valores pendentes e despesas."
        actions={manage && <>
          <Button variant="secondary" onClick={() => setExpense({})}><ArrowDownCircle className="h-4 w-4" />Nova despesa</Button>
          <Button onClick={() => setPayment({})}><Plus className="h-4 w-4" />Registrar pagamento</Button>
        </>} />

      <Card className="mb-4 flex flex-col gap-3 p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">{presets.map(([l, fn]) => <Button key={l} variant="secondary" size="sm" onClick={fn}>{l}</Button>)}</div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="De" />
          <span className="text-sm muted">até</span>
          <input type="date" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Até" />
        </div>
      </Card>

      {summary.isLoading ? <Loading /> : summary.error ? <ErrorState error={summary.error} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Recebido no período" value={money(s.received)} icon={<ArrowUpCircle className="h-5 w-5" />} tone="green" hint={`Hoje: ${money(s.received_today)} · Mês: ${money(s.received_month)}`} />
            <StatCard label="Despesas no período" value={money(s.expenses)} icon={<ArrowDownCircle className="h-5 w-5" />} tone="red" />
            <StatCard label="Saldo do período" value={money(s.balance)} icon={<Scale className="h-5 w-5" />} tone={s.balance >= 0 ? 'brand' : 'red'} />
            <StatCard label="Pendente" value={money(s.pending + s.unpaid.amount)} icon={<Clock className="h-5 w-5" />} tone="amber"
              hint={`${money(s.pending)} lançado · ${money(s.unpaid.amount)} em ${s.unpaid.count} atendimento(s) sem pagamento`} />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <ChartCard title="Recebimentos por dia" subtitle={`${shortDate(from)} a ${shortDate(to)}`}>
                <BarsChart data={s.daily} x="date" y="income" name="Recebido" fmt={(v) => money(v).replace(',00', '')} xFmt={shortDate} height={220} />
              </ChartCard>
            </div>
            <Card className="p-4">
              <p className="mb-3 font-semibold">Formas de pagamento</p>
              {!s.byMethod.length ? <p className="text-sm muted">Sem recebimentos no período.</p> : (
                <ul className="space-y-3">
                  {s.byMethod.map((m: any) => {
                    const pct = s.received ? (m.total / s.received) * 100 : 0
                    return (
                      <li key={m.method} className="text-sm">
                        <div className="flex justify-between"><span>{METHODS[m.method]} <span className="muted">({m.count})</span></span><b>{money(m.total)}</b></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
                      </li>
                    )
                  })}
                </ul>
              )}
              {s.expensesByCategory.length > 0 && <>
                <p className="mb-2 mt-5 font-semibold">Despesas por categoria</p>
                <ul className="space-y-1 text-sm">{s.expensesByCategory.map((c: any) => <li key={c.category} className="flex justify-between"><span>{c.category}</span><b>{money(c.total)}</b></li>)}</ul>
              </>}
            </Card>
          </div>
        </>
      )}

      {(pending.data?.length ?? 0) > 0 && (
        <Card className="mt-4 border-amber-500/30 p-4">
          <p className="mb-2 font-semibold text-amber-600">Valores pendentes ({pending.data!.length})</p>
          <ul className="divide-y divide-ink/5 text-sm">
            {pending.data!.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">{p.description}{p.client_name && <span className="muted"> · {p.client_name}</span>}{p.due_date && <span className="muted"> · vence {p.due_date.split('-').reverse().join('/')}</span>}</span>
                <span className="flex items-center gap-2"><b>{money(p.amount_cents)}</b>{manage && <Button size="sm" variant="secondary" onClick={() => setPayment({ ...p, status: 'paid' })}>Marcar como recebido</Button>}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mt-6">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'pagamentos', label: 'Histórico de pagamentos' }, { value: 'despesas', label: 'Despesas' }]} />
        <Card className="mt-3 overflow-hidden">
          {tab === 'pagamentos' ? (
            payments.isLoading ? <Loading /> : !payments.data?.length ? <Empty icon={<Wallet className="h-6 w-6" />} title="Nenhum pagamento no período" /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Data</th><th>Descrição</th><th>Cliente</th><th>Forma</th><th>Status</th><th className="text-right">Valor</th><th /></tr></thead>
                  <tbody>
                    {payments.data.map((p) => (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap">{fmtDateTime(p.paid_at ?? p.created_at, tz)}</td>
                        <td>{p.description}{p.appointment_code && <span className="ml-1 text-xs muted">#{p.appointment_code}</span>}</td>
                        <td>{p.client_name ?? '—'}</td>
                        <td className="whitespace-nowrap">{METHODS[p.method]}</td>
                        <td><Badge className={PSTATUS[p.status].cls}>{PSTATUS[p.status].label}</Badge></td>
                        <td className="whitespace-nowrap text-right font-semibold">{money(p.amount_cents)}</td>
                        <td>{manage && <IconButton label="Editar" onClick={() => setPayment(p)}><Pencil className="h-4 w-4" /></IconButton>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            expenses.isLoading ? <Loading /> : !expenses.data?.length ? <Empty title="Nenhuma despesa no período" /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Situação</th><th className="text-right">Valor</th><th /></tr></thead>
                  <tbody>
                    {expenses.data.map((e) => (
                      <tr key={e.id}>
                        <td className="whitespace-nowrap">{e.date.split('-').reverse().join('/')}</td>
                        <td>{e.description}</td><td>{e.category}</td>
                        <td>{e.paid ? <Badge className="bg-emerald-500/15 text-emerald-600">Paga</Badge> : <Badge className="bg-amber-500/15 text-amber-600">A pagar</Badge>}</td>
                        <td className="whitespace-nowrap text-right font-semibold">{money(e.amount_cents)}</td>
                        <td>{manage && <IconButton label="Editar" onClick={() => setExpense(e)}><Pencil className="h-4 w-4" /></IconButton>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </Card>
      </div>
      <PaymentForm value={payment} onClose={() => setPayment(null)} />
      <ExpenseForm value={expense} onClose={() => setExpense(null)} />
    </div>
  )
}

function useFinanceRefresh() {
  const qc = useQueryClient()
  return () => ['finance-summary', 'payments', 'expenses', 'appointment', 'appointments', 'client'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
}

function PaymentForm({ value, onClose }: { value: any; onClose: () => void }) {
  const { tz } = useSession()
  const toast = useToast()
  const refresh = useFinanceRefresh()
  const [f, setF] = useState<any>({})
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState(false)
  useLayoutEffect(() => {
    if (value) setF({ description: value.description ?? '', amount_cents: value.amount_cents ?? 0, method: value.method ?? 'pix', status: value.status ?? 'paid',
      due_date: value.due_date ?? '', appointment_id: value.appointment_id ?? null, client_id: value.client_id ?? null, paid_date: todayIn(tz) })
  }, [value]) // eslint-disable-line
  async function save() {
    setBusy(true)
    try {
      const body = { ...f, due_date: f.due_date || null, paid_at: f.status === 'paid' ? (value.paid_at ?? zonedToUtc(f.paid_date, new Date().toTimeString().slice(0, 5), tz)) : null }
      delete body.paid_date
      if (value.id) await api.put(`/app/finance/payments/${value.id}`, body); else await api.post('/app/finance/payments', body)
      toast.success('Pagamento salvo.'); refresh(); onClose()
    } catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  async function remove() { try { await api.del(`/app/finance/payments/${value.id}`); refresh(); setDel(false); onClose() } catch (e) { toast.fromError(e) } }
  return (
    <Modal open={!!value} onClose={onClose} title={value?.id ? 'Editar pagamento' : 'Registrar pagamento'}
      footer={<>{value?.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setDel(true)}><Trash2 className="h-4 w-4" />Excluir</Button>}
        <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Descrição" value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} className="sm:col-span-2" />
        <MoneyInput label="Valor" value={f.amount_cents ?? 0} onChange={(v) => setF({ ...f, amount_cents: v })} />
        <Select label="Forma de pagamento" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
          {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          {Object.entries(PSTATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        {f.status === 'pending' ? <Input label="Vencimento" type="date" value={f.due_date ?? ''} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
          : !value?.id && f.status === 'paid' ? <Input label="Data do recebimento" type="date" value={f.paid_date ?? ''} onChange={(e) => setF({ ...f, paid_date: e.target.value })} /> : <div />}
        {f.appointment_id && <p className="text-xs muted sm:col-span-2">Vinculado a um agendamento.</p>}
      </div>
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={remove} danger title="Excluir pagamento" confirmLabel="Excluir" text="Esta ação não pode ser desfeita." />
    </Modal>
  )
}

function ExpenseForm({ value, onClose }: { value: any; onClose: () => void }) {
  const { tz } = useSession()
  const toast = useToast()
  const refresh = useFinanceRefresh()
  const [f, setF] = useState<any>({})
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => { if (value) setF({ description: value.description ?? '', category: value.category ?? 'Geral', amount_cents: value.amount_cents ?? 0, date: value.date ?? todayIn(tz), paid: value.paid ?? true }) }, [value]) // eslint-disable-line
  async function save() {
    setBusy(true)
    try { if (value.id) await api.put(`/app/finance/expenses/${value.id}`, f); else await api.post('/app/finance/expenses', f); toast.success('Despesa salva.'); refresh(); onClose() }
    catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  async function remove() { try { await api.del(`/app/finance/expenses/${value.id}`); refresh(); onClose() } catch (e) { toast.fromError(e) } }
  return (
    <Modal open={!!value} onClose={onClose} title={value?.id ? 'Editar despesa' : 'Nova despesa'}
      footer={<>{value?.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}><Trash2 className="h-4 w-4" />Excluir</Button>}
        <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Descrição" value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} className="sm:col-span-2" />
        <MoneyInput label="Valor" value={f.amount_cents ?? 0} onChange={(v) => setF({ ...f, amount_cents: v })} />
        <Input label="Data" type="date" value={f.date ?? ''} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <Input label="Categoria" list="exp-cats" value={f.category ?? ''} onChange={(e) => setF({ ...f, category: e.target.value })} />
        <datalist id="exp-cats">{['Aluguel', 'Produtos', 'Salários', 'Comissões', 'Contas', 'Marketing', 'Impostos', 'Manutenção', 'Geral'].map((c) => <option key={c} value={c} />)}</datalist>
        <div className="sm:pt-7"><Toggle checked={!!f.paid} onChange={(v) => setF({ ...f, paid: v })} label="Já paga" /></div>
      </div>
    </Modal>
  )
}
