import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { fmtDateTime } from '../../lib/format'
import { Card, ErrorState, Loading, PageHeader } from '../../components/ui'

export const ACTIONS: Record<string, string> = {
  'auth.login': 'Entrou no sistema', 'auth.login_failed': 'Tentativa de login falhou', 'auth.password_changed': 'Alterou a senha', 'auth.password_reset': 'Redefiniu a senha',
  'tenant.signup': 'Empresa cadastrada', 'tenant.branding': 'Alterou a identidade visual', 'tenant.settings': 'Alterou o funcionamento', 'tenant.profile': 'Alterou dados da empresa',
  'appointment.create': 'Criou agendamento', 'appointment.public_create': 'Agendamento pela página online', 'appointment.reschedule': 'Reagendou', 'appointment.update': 'Editou agendamento',
  'appointment.completed': 'Concluiu atendimento', 'appointment.canceled': 'Cancelou agendamento', 'appointment.no_show': 'Marcou falta', 'appointment.confirmed': 'Confirmou agendamento',
  'appointment.client_cancel': 'Cliente cancelou online', 'client.create': 'Cadastrou cliente', 'client.update': 'Editou cliente', 'client.delete': 'Excluiu cliente', 'client.deactivate': 'Inativou cliente',
  'service.create': 'Criou serviço', 'service.update': 'Editou serviço', 'service.delete': 'Excluiu serviço', 'staff.create': 'Cadastrou profissional', 'staff.update': 'Editou profissional',
  'staff.hours': 'Alterou horários', 'block.create': 'Bloqueou horário', 'block.delete': 'Removeu bloqueio', 'payment.create': 'Registrou pagamento', 'payment.update': 'Editou pagamento',
  'payment.delete': 'Excluiu pagamento', 'expense.create': 'Registrou despesa', 'expense.delete': 'Excluiu despesa', 'user.create': 'Criou usuário', 'user.update': 'Editou usuário',
  'user.delete': 'Excluiu usuário', 'role.permissions': 'Alterou permissões', 'notification.template': 'Editou modelo de mensagem', 'notification.whatsapp_config': 'Alterou conexão WhatsApp',
}

export default function Audit() {
  const { tz } = useSession()
  const q = useQuery<any[]>({ queryKey: ['audit'], queryFn: () => api.get('/app/company/audit') })
  return (
    <div>
      <PageHeader title="Registro de atividades" subtitle="Últimas 300 ações importantes realizadas na sua empresa." />
      <Card className="overflow-hidden">
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>IP</th></tr></thead>
            <tbody>{q.data!.map((l) => (
              <tr key={l.id}><td className="whitespace-nowrap">{fmtDateTime(l.created_at, tz)}</td>
                <td>{l.actor_name ?? (l.actor_type === 'client' ? 'Cliente' : l.actor_type === 'master' ? 'Suporte da plataforma' : '—')}</td>
                <td>{ACTIONS[l.action] ?? l.action}</td><td className="text-xs muted">{l.ip ?? ''}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  )
}
