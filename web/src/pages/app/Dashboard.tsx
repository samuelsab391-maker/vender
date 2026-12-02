import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck2, CalendarClock, CalendarX2, CheckCircle2, DollarSign, Percent, Plus, TrendingUp, UsersRound } from 'lucide-react'
import { api } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { fmtTime, money, shortDate, STATUS, WEEKDAYS_SHORT, fmtDate } from '../../lib/format'
import { BarsChart, ChartCard, TrendChart } from '../../components/charts'
import { Avatar, Badge, Card, Empty, ErrorState, Loading, PageHeader, StatCard } from '../../components/ui'
import type { Appointment } from '../../lib/types'

export default function Dashboard() {
  const { me, tz } = useSession()
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get('/app/dashboard'), refetchInterval: 60_000 })
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { kpis, next, daily, hours, weekdays } = q.data
  const money_ = kpis.revenue_month !== undefined
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  const busiest = [...hours].sort((a: any, b: any) => b.total - a.total)[0]

  return (
    <div>
      <PageHeader title={`${greet}, ${me.user.name.split(' ')[0]}!`} subtitle={`Resumo de ${me.tenant.name}`}
        actions={<Link to="/app/agenda?novo=1" className="btn btn-primary"><Plus className="h-4 w-4" />Novo agendamento</Link>} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Agendamentos hoje" value={kpis.today} icon={<CalendarClock className="h-5 w-5" />} />
        <StatCard label="Futuros" value={kpis.upcoming} icon={<CalendarCheck2 className="h-5 w-5" />} tone="sky" />
        <StatCard label="Concluídos no mês" value={kpis.completed_month} icon={<CheckCircle2 className="h-5 w-5" />} tone="green" />
        <StatCard label="Cancelados no mês" value={kpis.canceled_month} icon={<CalendarX2 className="h-5 w-5" />} tone="red" hint={`${kpis.no_show_month} falta(s)`} />
        <StatCard label="Clientes cadastrados" value={kpis.clients} icon={<UsersRound className="h-5 w-5" />} tone="amber" />
        <StatCard label="Taxa de cancelamento" value={`${kpis.cancel_rate.toLocaleString('pt-BR')}%`} icon={<Percent className="h-5 w-5" />} tone="red" hint="no mês atual" />
        {money_ && <StatCard label="Faturamento hoje" value={money(kpis.revenue_today)} icon={<DollarSign className="h-5 w-5" />} tone="green" hint="atendimentos concluídos" />}
        {money_ && <StatCard label="Faturamento no mês" value={money(kpis.revenue_month)} icon={<TrendingUp className="h-5 w-5" />} tone="green" hint="atendimentos concluídos" />}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {money_ && (
            <ChartCard title="Faturamento" subtitle="Últimos 30 dias — atendimentos concluídos">
              <TrendChart data={daily} x="date" y="revenue" name="Faturamento" fmt={(v) => money(v).replace(',00', '')} xFmt={shortDate} />
            </ChartCard>
          )}
          <ChartCard title="Agendamentos por dia" subtitle="Últimos 30 dias (sem cancelados)">
            <BarsChart data={daily} x="date" y="appointments" name="Agendamentos" xFmt={shortDate} height={220} />
          </ChartCard>
          <div className="grid gap-4 md:grid-cols-2">
            <ChartCard title="Horários mais movimentados" subtitle={busiest ? `Pico às ${busiest.hour}h — últimos 90 dias` : 'Últimos 90 dias'}>
              {hours.length ? <BarsChart data={hours} x="hour" y="total" name="Agendamentos" xFmt={(h) => `${h}h`} height={200} />
                : <p className="py-10 text-center text-sm muted">Sem dados ainda.</p>}
            </ChartCard>
            <ChartCard title="Dias mais movimentados" subtitle="Últimos 90 dias">
              {weekdays.length ? <BarsChart data={weekdays} x="weekday" y="total" name="Agendamentos" xFmt={(d) => WEEKDAYS_SHORT[d]} height={200} />
                : <p className="py-10 text-center text-sm muted">Sem dados ainda.</p>}
            </ChartCard>
          </div>
        </div>

        <Card className="h-fit p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">Próximos atendimentos</h3>
            <Link to="/app/agenda" className="text-xs font-medium text-brand">Ver agenda</Link>
          </div>
          {next.length === 0 ? <Empty title="Nenhum atendimento próximo" text="Os próximos agendamentos aparecerão aqui." /> : (
            <ul className="divide-y divide-ink/5">
              {next.map((a: Appointment) => (
                <li key={a.id} className="flex items-center gap-3 py-3">
                  <div className="w-14 shrink-0 text-center">
                    <p className="text-sm font-bold">{fmtTime(a.starts_at, tz)}</p>
                    <p className="text-[11px] muted">{fmtDate(a.starts_at, tz, { day: '2-digit', month: 'short' })}</p>
                  </div>
                  <Avatar name={a.client_name} size={32} color={a.staff_color} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.client_name}</p>
                    <p className="truncate text-xs muted">{a.service_name} · {a.staff_name}</p>
                  </div>
                  <Badge className={STATUS[a.status].cls}>{STATUS[a.status].label}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
