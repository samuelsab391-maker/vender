import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck2, CalendarX2, DollarSign, Download, Receipt, UserPlus, UserX } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { addDays, money, todayIn } from '../../lib/format'
import { BarsChart, ChartCard } from '../../components/charts'
import { Button, Card, ErrorState, Loading, PageHeader, StatCard } from '../../components/ui'

function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return
  const head = Object.keys(rows[0])
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = [head.join(';'), ...rows.map((r) => head.map((h) => esc(r[h])).join(';'))].join('\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
}

export default function Reports() {
  const { tz, feature } = useSession()
  const today = todayIn(tz)
  const [from, setFrom] = useState(addDays(today, -29))
  const [to, setTo] = useState(today)
  const q = useQuery<any>({ queryKey: ['reports', from, to], queryFn: () => api.get(`/app/reports${qs({ from, to })}`) })
  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Desempenho por período, serviço e profissional."
        actions={<div className="flex flex-wrap items-center gap-2">
          <input type="date" className="input w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="De" />
          <span className="text-sm muted">até</span>
          <input type="date" className="input w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Até" />
        </div>} />
      {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (() => {
        const { summary: s, byService, byStaff, newClients, bySource, advanced } = q.data
        const online = bySource.find((x: any) => x.source === 'public')?.total ?? 0
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Faturamento" value={money(s.revenue)} icon={<DollarSign className="h-5 w-5" />} tone="green" hint="atendimentos concluídos" />
              <StatCard label="Ticket médio" value={money(s.avg_ticket)} icon={<Receipt className="h-5 w-5" />} />
              <StatCard label="Concluídos" value={`${s.completed} / ${s.total}`} icon={<CalendarCheck2 className="h-5 w-5" />} tone="sky" hint={`${online} agendado(s) online`} />
              <StatCard label="Cancelamentos" value={s.canceled} icon={<CalendarX2 className="h-5 w-5" />} tone="red" hint={s.total ? `${((s.canceled / s.total) * 100).toFixed(1)}% do total` : undefined} />
              <StatCard label="Faltas" value={s.no_show} icon={<UserX className="h-5 w-5" />} tone="amber" />
              <StatCard label="Clientes atendidos" value={s.clients} icon={<CalendarCheck2 className="h-5 w-5" />} />
              <StatCard label="Novos clientes" value={newClients} icon={<UserPlus className="h-5 w-5" />} tone="green" />
              {advanced && <StatCard label="Retenção" value={advanced.retention.total ? `${Math.round((advanced.retention.returning / advanced.retention.total) * 100)}%` : '—'} icon={<UserPlus className="h-5 w-5" />} tone="sky" hint="clientes com 2+ visitas" />}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="Serviços mais realizados" subtitle="Quantidade (sem cancelados)"
                action={<Button variant="ghost" size="sm" onClick={() => downloadCsv('servicos.csv', byService.map((r: any) => ({ servico: r.name, quantidade: r.total, faturamento: (r.revenue / 100).toFixed(2) })))}><Download className="h-4 w-4" />CSV</Button>}>
                {byService.length ? <BarsChart data={byService} x="name" y="total" name="Atendimentos" horizontal /> : <p className="py-8 text-center text-sm muted">Sem dados no período.</p>}
              </ChartCard>
              <ChartCard title="Faturamento por profissional" subtitle="Atendimentos concluídos"
                action={<Button variant="ghost" size="sm" onClick={() => downloadCsv('profissionais.csv', byStaff.map((r: any) => ({ profissional: r.name, atendimentos: r.total, concluidos: r.completed, faturamento: (r.revenue / 100).toFixed(2) })))}><Download className="h-4 w-4" />CSV</Button>}>
                {byStaff.length ? <BarsChart data={byStaff} x="name" y="revenue" name="Faturamento" fmt={money} horizontal /> : <p className="py-8 text-center text-sm muted">Sem dados no período.</p>}
              </ChartCard>
            </div>
            <Card className="overflow-hidden">
              <p className="border-b border-ink/10 px-4 py-3 font-semibold">Desempenho da equipe</p>
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Profissional</th><th>Agendamentos</th><th>Concluídos</th><th className="text-right">Faturamento</th></tr></thead>
                <tbody>{byStaff.map((r: any) => <tr key={r.name}><td><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />{r.name}</td><td>{r.total}</td><td>{r.completed}</td><td className="text-right font-semibold">{money(r.revenue)}</td></tr>)}</tbody>
              </table></div>
            </Card>
            {advanced ? (
              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-ink/10 px-4 py-3">
                  <p className="font-semibold">Melhores clientes</p>
                  <Button variant="ghost" size="sm" onClick={() => downloadCsv('clientes.csv', advanced.topClients.map((r: any) => ({ cliente: r.name, visitas: r.visits, valor: (r.revenue / 100).toFixed(2) })))}><Download className="h-4 w-4" />CSV</Button>
                </div>
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>Cliente</th><th>Visitas</th><th className="text-right">Valor</th></tr></thead>
                  <tbody>{advanced.topClients.map((r: any) => <tr key={r.name}><td>{r.name}</td><td>{r.visits}</td><td className="text-right font-semibold">{money(r.revenue)}</td></tr>)}</tbody>
                </table></div>
              </Card>
            ) : !feature('advanced') && <p className="text-center text-sm muted">Relatórios completos (melhores clientes, retenção) disponíveis no plano Premium.</p>}
          </div>
        )
      })()}
    </div>
  )
}
