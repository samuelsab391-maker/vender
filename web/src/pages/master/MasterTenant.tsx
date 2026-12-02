import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, Lock, RotateCcw, Trash2, Unlock } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { fmtDate, fmtDateTime, money } from '../../lib/format'
import { Badge, Button, Card, ConfirmDialog, ErrorState, Input, Loading, Select, Textarea, useToast } from '../../components/ui'
import { TSTATUS } from './MasterTenants'
import { ACTIONS } from '../app/Audit'

const TZ = 'America/Sao_Paulo'

export default function MasterTenant() {
  const { id } = useParams()
  const toast = useToast()
  const nav = useNavigate()
  const q = useQuery<any>({ queryKey: ['master-tenant', id], queryFn: () => api.get(`/master/tenants/${id}`) })
  const plans = useQuery<any[]>({ queryKey: ['master-plans'], queryFn: () => api.get('/master/plans') })
  const [f, setF] = useState<any>(null)
  const [busy, setBusy] = useState('')
  const [block, setBlock] = useState(false)
  const [reason, setReason] = useState('')
  const [danger, setDanger] = useState<'delete' | 'purge' | null>(null)
  const [conf, setConf] = useState({ password: '', confirmSlug: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  useEffect(() => { if (q.data) setF({ name: q.data.name, slug: q.data.slug, email: q.data.email ?? '', phone: q.data.phone ?? '', planCode: plans.data?.find((p) => p.id === q.data.plan_id)?.code ?? '' }) }, [q.data, plans.data])
  if (q.isLoading || !f) return <Loading />
  if (q.error) return <ErrorState error={q.error} />
  const t = q.data

  async function act(name: string, fn: () => Promise<unknown>, msg: string) {
    setBusy(name)
    try { await fn(); toast.success(msg); q.refetch() } catch (e) { const err = e as ApiError; if (err.fields) setErrs(err.fields); toast.fromError(e); throw e } finally { setBusy('') }
  }
  return (
    <div className="space-y-6">
      <Link to="/master/empresas" className="inline-flex items-center gap-1 text-sm muted"><ArrowLeft className="h-4 w-4" />Empresas</Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-bold">{t.name}</h1><Badge className={TSTATUS[t.status].cls}>{TSTATUS[t.status].label}</Badge></div>
          <p className="text-sm muted">Criada em {fmtDate(t.created_at, TZ)} · Plano {t.plan_name}{t.blocked_reason && ` · Motivo do bloqueio: ${t.blocked_reason}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {t.status !== 'deleted' && <a href={`/empresa/${t.slug}`} target="_blank" rel="noreferrer" className="btn btn-secondary"><ExternalLink className="h-4 w-4" />Página pública</a>}
          {t.status === 'active' && <Button variant="secondary" onClick={() => setBlock(true)}><Lock className="h-4 w-4" />Bloquear</Button>}
          {t.status === 'blocked' && <Button variant="secondary" loading={busy === 'unblock'} onClick={() => act('unblock', () => api.post(`/master/tenants/${id}/unblock`), 'Empresa desbloqueada.')}><Unlock className="h-4 w-4" />Desbloquear</Button>}
          {t.status === 'deleted' && <Button variant="secondary" loading={busy === 'restore'} onClick={() => act('restore', () => api.post(`/master/tenants/${id}/restore`), 'Empresa restaurada.')}><RotateCcw className="h-4 w-4" />Restaurar</Button>}
          {t.status !== 'deleted' ? <Button variant="danger" onClick={() => setDanger('delete')}><Trash2 className="h-4 w-4" />Excluir</Button>
            : <Button variant="danger" onClick={() => setDanger('purge')}><Trash2 className="h-4 w-4" />Remover definitivamente</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Profissionais', t.usage.staff], ['Serviços', t.usage.services], ['Clientes', t.usage.clients], ['Agendamentos', t.usage.appointments]].map(([l, v]) => (
          <Card key={l} className="p-4"><p className="text-xs uppercase muted">{l}</p><p className="text-2xl font-bold">{v}</p></Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">Dados e plano</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} />
            <Input label="Endereço (slug)" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} error={errs.slug} />
            <Input label="E-mail" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
            <Input label="Telefone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            <Select label="Plano" value={f.planCode} onChange={(e) => setF({ ...f, planCode: e.target.value })}>
              {(plans.data ?? []).map((p) => <option key={p.code} value={p.code}>{p.name} — {money(p.price_cents)}</option>)}
            </Select>
          </div>
          <div className="flex justify-end"><Button loading={busy === 'save'} onClick={() => act('save', () => api.put(`/master/tenants/${id}`, { ...f, email: f.email || null, phone: f.phone || null }), 'Empresa atualizada.').catch(() => {})}>Salvar</Button></div>
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Usuários ({t.users.length})</h2>
          <ul className="divide-y divide-ink/5 text-sm">{t.users.map((u: any) => (
            <li key={u.id} className="flex justify-between gap-2 py-2"><span className="min-w-0 truncate">{u.name} <span className="muted">· {u.email}</span></span><span className="shrink-0 text-xs muted">{u.role}{!u.active && ' (inativo)'}</span></li>
          ))}</ul>
          <h2 className="mb-3 mt-5 font-semibold">Assinaturas</h2>
          <ul className="space-y-1 text-sm">{t.subscriptions.map((s: any) => (
            <li key={s.id} className="flex justify-between"><span>{s.plan_name} · {s.status}</span><span className="muted">{money(s.price_cents)} · {s.current_period_end ? fmtDate(s.current_period_end, TZ) : '—'}</span></li>
          ))}</ul>
        </Card>
      </div>
      <Card className="p-5">
        <h2 className="mb-3 font-semibold">Atividade recente</h2>
        <ul className="space-y-1 text-sm">{t.activity.map((a: any, i: number) => (
          <li key={i} className="flex justify-between gap-2"><span>{ACTIONS[a.action] ?? a.action} <span className="muted">· {a.actor_name ?? a.actor_type}</span></span><span className="shrink-0 text-xs muted">{fmtDateTime(a.created_at, TZ)}</span></li>
        ))}{!t.activity.length && <p className="muted">Sem atividade.</p>}</ul>
      </Card>

      <ConfirmDialog open={block} onClose={() => setBlock(false)} title="Bloquear empresa" confirmLabel="Bloquear" danger loading={busy === 'block'}
        onConfirm={() => act('block', () => api.post(`/master/tenants/${id}/block`, { reason }), 'Empresa bloqueada.').then(() => setBlock(false)).catch(() => {})}
        text="Todos os usuários serão desconectados e a página de agendamento ficará indisponível. Os dados são mantidos.">
        <Textarea label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
      </ConfirmDialog>
      <ConfirmDialog open={!!danger} onClose={() => { setDanger(null); setConf({ password: '', confirmSlug: '' }); setErrs({}) }} danger loading={busy === 'danger'}
        title={danger === 'purge' ? 'Remover definitivamente' : 'Excluir empresa'} confirmLabel={danger === 'purge' ? 'Remover todos os dados' : 'Excluir empresa'}
        onConfirm={() => act('danger', () => api.post(`/master/tenants/${id}/${danger}`, conf), danger === 'purge' ? 'Empresa removida.' : 'Empresa excluída.')
          .then(() => { if (danger === 'purge') nav('/master/empresas'); setDanger(null) }).catch(() => {})}
        text={danger === 'purge'
          ? <><b>Esta ação é irreversível.</b> Todos os dados (clientes, agendamentos, financeiro, arquivos) serão apagados. Recomenda-se gerar um backup antes.</>
          : 'A empresa perde o acesso, a assinatura é cancelada e a página pública sai do ar. Os dados ficam retidos e podem ser restaurados.'}>
        <Input label={`Digite o endereço da empresa (${t.slug})`} value={conf.confirmSlug} onChange={(e) => setConf({ ...conf, confirmSlug: e.target.value })} error={errs.confirmSlug} />
        <Input label="Sua senha de administrador master" type="password" value={conf.password} onChange={(e) => setConf({ ...conf, password: e.target.value })} error={errs.password} autoComplete="current-password" />
      </ConfirmDialog>
    </div>
  )
}
