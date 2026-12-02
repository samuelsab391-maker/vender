import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { fmtDateTime } from '../../lib/format'
import { Card, ErrorState, Loading, PageHeader } from '../../components/ui'
import { ACTIONS } from '../app/Audit'

export default function MasterAudit() {
  const q = useQuery<any[]>({ queryKey: ['master-audit'], queryFn: () => api.get('/master/audit') })
  return (
    <div>
      <PageHeader title="Auditoria da plataforma" subtitle="Últimas 300 ações registradas em todas as empresas." />
      <Card className="overflow-hidden">
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Quando</th><th>Empresa</th><th>Ator</th><th>Ação</th><th>IP</th></tr></thead>
            <tbody>{q.data!.map((l) => (
              <tr key={l.id}><td className="whitespace-nowrap">{fmtDateTime(l.created_at, 'America/Sao_Paulo')}</td><td>{l.tenant_name ?? '—'}</td>
                <td>{l.actor_name ?? l.actor_type}</td><td>{ACTIONS[l.action] ?? l.action}</td><td className="text-xs muted">{l.ip}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  )
}
