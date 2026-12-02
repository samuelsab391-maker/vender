import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { api, ApiError, qs } from '../../lib/api'
import { fmtDate, typingPhone } from '../../lib/format'
import { Badge, Button, Card, Empty, ErrorState, Input, Loading, Modal, PageHeader, Select, useToast } from '../../components/ui'

export const TSTATUS: Record<string, { label: string; cls: string }> = {
  active: { label: 'Ativa', cls: 'bg-emerald-500/15 text-emerald-600' }, blocked: { label: 'Bloqueada', cls: 'bg-red-500/15 text-red-600' },
  deleted: { label: 'Excluída', cls: 'bg-zinc-500/15 text-zinc-500' },
}
const SUB: Record<string, string> = { trialing: 'Avaliação', active: 'Ativa', past_due: 'Pendente', canceled: 'Cancelada' }

export default function MasterTenants() {
  const [search, setSearch] = useState('')
  const [deb, setDeb] = useState('')
  const [status, setStatus] = useState('')
  const [create, setCreate] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDeb(search), 300); return () => clearTimeout(t) }, [search])
  const q = useQuery<any[]>({ queryKey: ['master-tenants', deb, status], queryFn: () => api.get(`/master/tenants${qs({ search: deb, status })}`) })
  return (
    <div>
      <PageHeader title="Empresas" subtitle={q.data ? `${q.data.length} empresa(s)` : undefined} actions={<Button onClick={() => setCreate(true)}><Plus className="h-4 w-4" />Cadastrar empresa</Button>} />
      <Card className="mb-4 grid gap-3 p-3 sm:grid-cols-[1fr_200px]">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" /><input className="input pl-9" placeholder="Nome, endereço ou e-mail" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Ativas e bloqueadas</option><option value="active">Ativas</option><option value="blocked">Bloqueadas</option><option value="deleted">Excluídas</option></select>
      </Card>
      <Card className="overflow-hidden">
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : !q.data!.length ? <Empty title="Nenhuma empresa encontrada" /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Empresa</th><th>Plano</th><th>Assinatura</th><th>Usuários</th><th>Agend. (mês)</th><th>Clientes</th><th>Criada em</th><th>Status</th></tr></thead>
            <tbody>{q.data!.map((t) => (
              <tr key={t.id}>
                <td><Link to={`/master/empresas/${t.id}`} className="font-medium hover:text-brand">{t.name}</Link><p className="text-xs muted">/{t.slug}</p></td>
                <td>{t.plan_name}</td><td>{SUB[t.subscription_status] ?? '—'}</td><td>{t.users}</td>
                <td>{t.appointments_month} <span className="text-xs muted">/ {t.appointments}</span></td><td>{t.clients}</td>
                <td className="whitespace-nowrap">{fmtDate(t.created_at, 'America/Sao_Paulo')}</td>
                <td><Badge className={TSTATUS[t.status].cls}>{TSTATUS[t.status].label}</Badge></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      <CreateTenant open={create} onClose={() => setCreate(false)} />
    </div>
  )
}

function CreateTenant({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const plans = useQuery<any[]>({ queryKey: ['master-plans'], queryFn: () => api.get('/master/plans'), enabled: open })
  const [f, setF] = useState({ companyName: '', slug: '', ownerName: '', email: '', password: '', phone: '', planCode: 'basic' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setErrs({})
    try { const r = await api.post('/master/tenants', { ...f, phone: f.phone || undefined }); toast.success('Empresa criada.'); nav(`/master/empresas/${r.id}`) }
    catch (e) { if ((e as ApiError).fields) setErrs((e as ApiError).fields!); toast.fromError(e) } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Cadastrar empresa" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Criar empresa</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome da empresa" value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} error={errs.companyName} />
        <Input label="Endereço (slug)" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} error={errs.slug} />
        <Input label="Nome do proprietário" value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} error={errs.ownerName} />
        <Input label="E-mail do proprietário" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
        <Input label="Senha inicial" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} error={errs.password} autoComplete="new-password" />
        <Input label="Telefone" value={f.phone} onChange={(e) => setF({ ...f, phone: typingPhone(e.target.value) })} error={errs.phone} />
        <Select label="Plano" value={f.planCode} onChange={(e) => setF({ ...f, planCode: e.target.value })}>
          {(plans.data ?? []).filter((p) => p.active).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </Select>
      </div>
    </Modal>
  )
}
