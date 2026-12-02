import { useEffect, useLayoutEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Lock, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { useStaff } from '../../lib/queries'
import { fmtDateTime } from '../../lib/format'
import { Avatar, Badge, Button, Card, ConfirmDialog, ErrorState, IconButton, Input, Loading, Modal, PageHeader, Select, Tabs, Toggle, useToast } from '../../components/ui'

const ROLES: Record<string, string> = { owner: 'Proprietário', admin: 'Administrador', manager: 'Gerente', staff: 'Funcionário' }
const RANK: Record<string, number> = { owner: 4, admin: 3, manager: 2, staff: 1 }

export default function UsersPage() {
  const { me, tz, feature } = useSession()
  const q = useQuery<any>({ queryKey: ['users'], queryFn: () => api.get('/app/company/users') })
  const [edit, setEdit] = useState<any>(null)
  const [tab, setTab] = useState<'usuarios' | 'perfis'>('usuarios')
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const canManage = (role: string) => me.user.role === 'owner' || RANK[me.user.role] > RANK[role]
  return (
    <div>
      <PageHeader title="Usuários e permissões" subtitle="Quem acessa o painel e o que cada perfil pode fazer."
        actions={tab === 'usuarios' && <Button onClick={() => setEdit({})}><Plus className="h-4 w-4" />Novo usuário</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'usuarios', label: 'Usuários' }, { value: 'perfis', label: 'Perfis de acesso' }]} />
      <div className="mt-4">
        {tab === 'usuarios' ? (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-ink/5">
              {q.data.users.map((u: any) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={u.name} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{u.name}{u.id === me.user.id && <span className="ml-1 text-xs muted">(você)</span>}</p>
                    <p className="truncate text-xs muted">{u.email}{u.staff_name && ` · Agenda: ${u.staff_name}`}{u.last_login_at && ` · Último acesso ${fmtDateTime(u.last_login_at, tz)}`}</p>
                  </div>
                  {!u.active && <Badge className="bg-zinc-500/15 text-zinc-500">Inativo</Badge>}
                  <Badge className="bg-brand/10 text-brand">{ROLES[u.role]}</Badge>
                  {u.role !== 'owner' && canManage(u.role) && <IconButton label="Editar" onClick={() => setEdit(u)}><Pencil className="h-4 w-4" /></IconButton>}
                </li>
              ))}
            </ul>
          </Card>
        ) : <RolesEditor roles={q.data.roles} catalog={me.permissionCatalog} enabled={feature('custom_permissions')} canManage={canManage} onSaved={() => q.refetch()} />}
      </div>
      <UserForm value={edit} onClose={() => setEdit(null)} onSaved={() => q.refetch()} canManage={canManage} />
    </div>
  )
}

function UserForm({ value, onClose, onSaved, canManage }: { value: any; onClose: () => void; onSaved: () => void; canManage: (r: string) => boolean }) {
  const toast = useToast()
  const staff = useStaff().data ?? []
  const [f, setF] = useState<any>({})
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState(false)
  useLayoutEffect(() => { if (value) { setErrs({}); setF({ name: value.name ?? '', email: value.email ?? '', role: value.role ?? 'staff', staff_id: value.staff_id ?? '', active: value.active ?? true, password: '' }) } }, [value])
  async function save() {
    setBusy(true); setErrs({})
    try {
      const body = { ...f, staff_id: f.staff_id || null, password: f.password || undefined }
      if (value.id) await api.put(`/app/company/users/${value.id}`, body); else await api.post('/app/company/users', body)
      toast.success('Usuário salvo.'); onSaved(); onClose()
    } catch (e) { if ((e as ApiError).fields) setErrs((e as ApiError).fields!); toast.fromError(e) } finally { setBusy(false) }
  }
  async function remove() { try { await api.del(`/app/company/users/${value.id}`); toast.success('Usuário removido.'); onSaved(); setDel(false); onClose() } catch (e) { toast.fromError(e) } }
  return (
    <Modal open={!!value} onClose={onClose} title={value?.id ? 'Editar usuário' : 'Novo usuário'}
      footer={<>{value?.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setDel(true)}><Trash2 className="h-4 w-4" />Excluir</Button>}
        <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} />
        <Input label="E-mail (login)" type="email" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
        <Select label="Perfil" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
          {['admin', 'manager', 'staff'].filter(canManage).map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}
        </Select>
        <Select label="Profissional vinculado (agenda própria)" value={f.staff_id ?? ''} onChange={(e) => setF({ ...f, staff_id: e.target.value })}>
          <option value="">Nenhum</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Input label={value?.id ? 'Nova senha (opcional)' : 'Senha inicial'} type="password" value={f.password ?? ''} onChange={(e) => setF({ ...f, password: e.target.value })}
          error={errs.password} hint="Mínimo 8 caracteres com letras e números." autoComplete="new-password" />
        <div className="sm:pt-7"><Toggle checked={!!f.active} onChange={(v) => setF({ ...f, active: v })} label="Acesso ativo" /></div>
      </div>
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={remove} danger title="Excluir usuário" confirmLabel="Excluir" text="O usuário perderá o acesso imediatamente." />
    </Modal>
  )
}

function RolesEditor({ roles, catalog, enabled, canManage, onSaved }: { roles: Record<string, string[]>; catalog: Record<string, string>; enabled: boolean; canManage: (r: string) => boolean; onSaved: () => void }) {
  const toast = useToast()
  const [draft, setDraft] = useState(roles)
  const [busy, setBusy] = useState('')
  useEffect(() => setDraft(roles), [roles])
  const toggle = (role: string, p: string) => setDraft((d) => ({ ...d, [role]: d[role].includes(p) ? d[role].filter((x) => x !== p) : [...d[role], p] }))
  async function save(role: string) {
    setBusy(role)
    try { await api.put(`/app/company/roles/${role}`, { permissions: draft[role] }); toast.success(`Permissões de ${ROLES[role]} salvas.`); onSaved() } catch (e) { toast.fromError(e) } finally { setBusy('') }
  }
  async function reset(role: string) { try { await api.post(`/app/company/roles/${role}/reset`); onSaved(); toast.success('Padrão restaurado.') } catch (e) { toast.fromError(e) } }
  const roleKeys = ['admin', 'manager', 'staff']
  return (
    <Card className="overflow-hidden">
      {!enabled && <p className="flex items-center gap-2 border-b border-ink/10 bg-brand/5 px-4 py-3 text-sm"><Lock className="h-4 w-4 text-brand" />Personalização de permissões disponível a partir do plano Profissional. Abaixo, as permissões padrão.</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Permissão</th><th className="text-center">Proprietário</th>{roleKeys.map((r) => <th key={r} className="text-center">{ROLES[r]}</th>)}</tr></thead>
          <tbody>
            {Object.entries(catalog).map(([k, label]) => (
              <tr key={k}>
                <td className="min-w-[220px]">{label}</td>
                <td className="text-center"><input type="checkbox" checked disabled aria-label="Proprietário sempre possui" /></td>
                {roleKeys.map((r) => (
                  <td key={r} className="text-center">
                    <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={draft[r]?.includes(k) ?? false}
                      disabled={!enabled || !canManage(r)} onChange={() => toggle(r, k)} aria-label={`${label} — ${ROLES[r]}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {enabled && (
            <tfoot><tr><td /><td />{roleKeys.map((r) => (
              <td key={r} className="text-center">
                {canManage(r) && <div className="flex flex-col items-center gap-1 py-2">
                  <Button size="sm" onClick={() => save(r)} loading={busy === r}>Salvar</Button>
                  <button className="inline-flex items-center gap-1 text-xs muted hover:text-ink" onClick={() => reset(r)}><RotateCcw className="h-3 w-3" />Padrão</button>
                </div>}
              </td>
            ))}</tr></tfoot>
          )}
        </table>
      </div>
    </Card>
  )
}
