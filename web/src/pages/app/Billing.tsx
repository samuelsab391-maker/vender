import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { api } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { fmtDate, money } from '../../lib/format'
import { Badge, Button, Card, cx, ErrorState, Loading, PageHeader, useToast } from '../../components/ui'

const SUB: Record<string, { label: string; cls: string }> = {
  trialing: { label: 'Em avaliação', cls: 'bg-sky-500/15 text-sky-600' }, active: { label: 'Ativa', cls: 'bg-emerald-500/15 text-emerald-600' },
  past_due: { label: 'Pagamento pendente', cls: 'bg-amber-500/15 text-amber-600' }, canceled: { label: 'Cancelada', cls: 'bg-red-500/15 text-red-600' },
}

export default function Billing() {
  const { tz, can } = useSession()
  const toast = useToast()
  const [sp] = useSearchParams()
  const q = useQuery<any>({ queryKey: ['billing'], queryFn: () => api.get('/app/billing') })
  const [busy, setBusy] = useState('')
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { subscription: s, plans, usage, payments, gateway, featureLabels, limitLabels } = q.data
  async function checkout(code: string) {
    setBusy(code)
    try { const r = await api.post('/app/billing/checkout', { planCode: code }); window.location.href = r.url } catch (e) { toast.fromError(e) } finally { setBusy('') }
  }
  const current = plans.find((p: any) => p.code === s?.plan_code)
  return (
    <div className="space-y-6">
      <PageHeader title="Assinatura" subtitle="Seu plano, uso e histórico de cobranças." />
      {sp.get('status') === 'sucesso' && <p className="rounded-brand-sm bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">Pagamento iniciado com sucesso. A assinatura é atualizada assim que o gateway confirmar.</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="text-sm muted">Plano atual</p>
          <p className="mt-1 text-2xl font-bold">{s?.plan_name ?? '—'}</p>
          {s && <Badge className={cx('mt-2', SUB[s.status].cls)}>{SUB[s.status].label}</Badge>}
          <p className="mt-3 text-sm">{money(s?.price_cents)}/mês</p>
          {s?.trial_ends_at && s.status === 'trialing' && <p className="text-sm muted">Avaliação até {fmtDate(s.trial_ends_at, tz)}</p>}
          {s?.current_period_end && s.status === 'active' && <p className="text-sm muted">Próxima renovação: {fmtDate(s.current_period_end, tz)}</p>}
        </Card>
        <Card className="p-5 lg:col-span-2">
          <p className="mb-3 font-semibold">Uso do plano</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(limitLabels).map(([k, label]) => {
              const max = current?.limits?.[k] ?? 0
              const used = usage[k] ?? 0
              const pct = max ? Math.min(100, (used / max) * 100) : 0
              return (
                <div key={k}>
                  <div className="flex justify-between text-sm"><span>{label as string}</span><span className="muted">{used} / {max.toLocaleString('pt-BR')}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/10"><div className={cx('h-full rounded-full', pct > 90 ? 'bg-red-500' : 'bg-brand')} style={{ width: `${pct}%` }} /></div>
                </div>
              )
            })}
          </div>
        </Card>
      </div>

      <div>
        <h2 className="mb-3 font-semibold">Planos disponíveis</h2>
        {!gateway && <p className="mb-3 rounded-brand-sm bg-ink/[.04] px-4 py-3 text-sm muted">O pagamento online ainda não está habilitado nesta plataforma. Para mudar de plano, fale com o suporte — a alteração é feita pelo administrador da plataforma.</p>}
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p: any) => (
            <Card key={p.code} className={cx('flex flex-col p-5', p.code === s?.plan_code && 'ring-2 ring-brand')}>
              <p className="text-lg font-semibold">{p.name}</p>
              <p className="text-sm muted">{p.description}</p>
              <p className="mt-3 text-2xl font-bold">{money(p.price_cents)}<span className="text-sm font-normal muted">/mês</span></p>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                {Object.entries(featureLabels).map(([k, l]) => (
                  <li key={k} className={cx('flex items-center gap-2', !p.features[k] && 'muted line-through')}>
                    {p.features[k] ? <Check className="h-4 w-4 text-brand" /> : <X className="h-4 w-4" />}{l as string}
                  </li>
                ))}
              </ul>
              {p.code === s?.plan_code && s?.status === 'active' ? <Button variant="secondary" disabled className="mt-4">Plano atual</Button>
                : can('billing.manage') && <Button className="mt-4" onClick={() => checkout(p.code)} loading={busy === p.code} disabled={!gateway}>{p.code === s?.plan_code ? 'Assinar este plano' : 'Mudar para este plano'}</Button>}
            </Card>
          ))}
        </div>
      </div>

      <Card className="overflow-hidden">
        <p className="border-b border-ink/10 px-4 py-3 font-semibold">Histórico de cobranças</p>
        {!payments.length ? <p className="px-4 py-6 text-sm muted">Nenhuma cobrança registrada.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Data</th><th>Referência</th><th>Status</th><th className="text-right">Valor</th></tr></thead>
            <tbody>{payments.map((p: any) => <tr key={p.id}><td>{fmtDate(p.paid_at ?? p.created_at, tz)}</td><td>{p.reference ?? p.method}</td><td>{p.status === 'paid' ? 'Pago' : p.status === 'pending' ? 'Pendente' : p.status === 'failed' ? 'Falhou' : 'Estornado'}</td><td className="text-right">{money(p.amount_cents)}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  )
}
