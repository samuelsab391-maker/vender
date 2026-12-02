import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Building2, CalendarDays, DollarSign, Hourglass, Lock, Users, UsersRound } from 'lucide-react'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { BarsChart, ChartCard } from '../../components/charts'
import { ErrorState, Loading, PageHeader, StatCard } from '../../components/ui'

const monthLabel = (m: string) => { const [y, mm] = m.split('-'); return `${mm}/${y.slice(2)}` }

export default function MasterDashboard() {
  const q = useQuery<any>({ queryKey: ['master-stats'], queryFn: () => api.get('/master/stats') })
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { totals: t, signups, byPlan } = q.data
  return (
    <div className="space-y-6">
      <PageHeader title="Visão geral da plataforma" subtitle="Métricas consolidadas de todas as empresas." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Empresas" value={t.tenants} icon={<Building2 className="h-5 w-5" />} hint={`${t.active_tenants} ativas`} />
        <StatCard label="Bloqueadas" value={t.blocked_tenants} icon={<Lock className="h-5 w-5" />} tone="red" />
        <StatCard label="MRR (assinaturas ativas)" value={money(t.mrr)} icon={<DollarSign className="h-5 w-5" />} tone="green" />
        <StatCard label="Recebido no mês" value={money(t.revenue_month)} icon={<DollarSign className="h-5 w-5" />} tone="green" />
        <StatCard label="Em avaliação" value={t.trialing} icon={<Hourglass className="h-5 w-5" />} tone="sky" />
        <StatCard label="Pagamento pendente" value={t.past_due} icon={<AlertTriangle className="h-5 w-5" />} tone="amber" />
        <StatCard label="Usuários" value={t.users} icon={<Users className="h-5 w-5" />} />
        <StatCard label="Agendamentos no mês" value={t.appointments_month.toLocaleString('pt-BR')} icon={<CalendarDays className="h-5 w-5" />} tone="sky" hint={`${t.appointments.toLocaleString('pt-BR')} no total · ${t.clients.toLocaleString('pt-BR')} clientes finais`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title="Novas empresas por mês" subtitle="Últimos 12 meses"><BarsChart data={signups} x="month" y="tenants" name="Empresas" xFmt={monthLabel} height={220} /></ChartCard>
        <ChartCard title="Agendamentos criados por mês" subtitle="Todas as empresas"><BarsChart data={signups} x="month" y="appointments" name="Agendamentos" xFmt={monthLabel} height={220} /></ChartCard>
        <ChartCard title="Empresas por plano"><BarsChart data={byPlan} x="name" y="total" name="Empresas" horizontal /></ChartCard>
      </div>
      <p className="text-xs muted"><UsersRound className="mr-1 inline h-3.5 w-3.5" />Os dados de clientes e agendamentos de cada empresa só são exibidos de forma agregada.</p>
    </div>
  )
}
