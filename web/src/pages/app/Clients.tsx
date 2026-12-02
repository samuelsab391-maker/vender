import { useEffect, useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Plus, Search, UsersRound } from 'lucide-react'
import { api, ApiError, qs } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { fmtDate, money, MONTHS, phoneMask, typingPhone } from '../../lib/format'
import type { Client } from '../../lib/types'
import { Avatar, Badge, Button, Card, Empty, ErrorState, Input, Loading, Modal, PageHeader, Select, Textarea, Toggle, useToast } from '../../components/ui'

export const CLIENT_STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: 'Ativo', cls: 'bg-emerald-500/15 text-emerald-600' },
  vip: { label: 'VIP', cls: 'bg-amber-500/15 text-amber-600' },
  inactive: { label: 'Inativo', cls: 'bg-zinc-500/15 text-zinc-500' },
  blocked: { label: 'Bloqueado', cls: 'bg-red-500/15 text-red-600' },
}

export default function Clients() {
  const { tz, can } = useSession()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [status, setStatus] = useState('')
  const [birthdayMonth, setBirthdayMonth] = useState('')
  const [sort, setSort] = useState('name')
  const [page, setPage] = useState(1)
  const [edit, setEdit] = useState<Partial<Client> | null>(null)
  useEffect(() => { const t = setTimeout(() => { setDebounced(search); setPage(1) }, 300); return () => clearTimeout(t) }, [search])

  const q = useQuery({
    queryKey: ['clients', debounced, status, birthdayMonth, sort, page],
    queryFn: () => api.get(`/app/clients${qs({ search: debounced, status, birthdayMonth, sort, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  })
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1

  return (
    <div>
      <PageHeader title="Clientes" subtitle={q.data ? `${q.data.total} cliente(s)` : undefined}
        actions={can('clients.manage') && <Button onClick={() => setEdit({})}><Plus className="h-4 w-4" />Novo cliente</Button>} />
      <Card className="mb-4 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
          <input className="input pl-9" placeholder="Buscar por nome, telefone ou e-mail" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} aria-label="Status">
          <option value="">Todos os status</option>
          {Object.entries(CLIENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select className="input" value={birthdayMonth} onChange={(e) => { setBirthdayMonth(e.target.value); setPage(1) }} aria-label="Aniversariantes">
          <option value="">Aniversariantes: todos</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar">
          <option value="name">Ordem alfabética</option><option value="recent">Mais recentes</option>
          <option value="spent">Maior valor gasto</option><option value="last_visit">Último atendimento</option>
        </select>
      </Card>

      <Card className="overflow-hidden">
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data.rows.length ? (
          <Empty icon={<UsersRound className="h-6 w-6" />} title="Nenhum cliente encontrado" text={debounced || status ? 'Ajuste os filtros.' : 'Clientes cadastrados aqui ou pela página de agendamento aparecem nesta lista.'} />
        ) : (
          <>
            <div className="table-wrap hidden md:block">
              <table className="table">
                <thead><tr><th>Cliente</th><th>Telefone</th><th>Atendimentos</th><th>Total gasto</th><th>Último atendimento</th><th>Status</th></tr></thead>
                <tbody>
                  {q.data.rows.map((c: Client) => (
                    <tr key={c.id}>
                      <td><Link to={`/app/clientes/${c.id}`} className="flex items-center gap-3 font-medium hover:text-brand"><Avatar name={c.name} size={32} />{c.name}</Link></td>
                      <td className="whitespace-nowrap">{phoneMask(c.phone)}</td>
                      <td>{c.completed_count} <span className="muted">/ {c.appointments_count}</span></td>
                      <td className="whitespace-nowrap">{money(c.total_spent_cents)}</td>
                      <td className="whitespace-nowrap">{c.last_visit ? fmtDate(c.last_visit, tz) : <span className="muted">—</span>}</td>
                      <td><Badge className={CLIENT_STATUS[c.status].cls}>{CLIENT_STATUS[c.status].label}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-ink/5 md:hidden">
              {q.data.rows.map((c: Client) => (
                <li key={c.id}>
                  <Link to={`/app/clientes/${c.id}`} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={c.name} size={36} />
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{c.name}</p><p className="text-xs muted">{phoneMask(c.phone)} · {money(c.total_spent_cents)}</p></div>
                    <Badge className={CLIENT_STATUS[c.status].cls}>{CLIENT_STATUS[c.status].label}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-ink/10 px-4 py-3 text-sm">
              <span className="muted">Página {page} de {pages}</span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          </>
        )}
      </Card>
      <ClientForm value={edit} onClose={() => setEdit(null)} />
    </div>
  )
}

export function ClientForm({ value, onClose }: { value: Partial<Client> | null; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState<any>({})
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => {
    if (value) {
      setErrs({})
      setF({ name: value.name ?? '', phone: value.phone ? phoneMask(value.phone) : '', email: value.email ?? '', birth_date: value.birth_date ?? '',
        notes: value.notes ?? '', status: value.status ?? 'active', whatsapp_opt_in: value.whatsapp_opt_in ?? true })
    }
  }, [value])
  async function save() {
    setBusy(true); setErrs({})
    try {
      const body = { ...f, phone: value?.phone && f.phone === phoneMask(value.phone) ? value.phone : f.phone }
      if (value?.id) await api.put(`/app/clients/${value.id}`, body); else await api.post('/app/clients', body)
      toast.success('Cliente salvo.')
      qc.invalidateQueries({ queryKey: ['clients'] }); qc.invalidateQueries({ queryKey: ['client'] })
      onClose()
    } catch (e) {
      const err = e as ApiError
      if (err.fields) setErrs(err.fields)
      toast.fromError(e)
    } finally { setBusy(false) }
  }
  return (
    <Modal open={!!value} onClose={onClose} title={value?.id ? 'Editar cliente' : 'Novo cliente'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} className="sm:col-span-2" />
        <Input label="Telefone / WhatsApp" inputMode="tel" value={f.phone ?? ''} onChange={(e) => setF({ ...f, phone: typingPhone(e.target.value) })} error={errs.phone} />
        <Input label="E-mail" type="email" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
        <Input label="Data de nascimento" type="date" value={f.birth_date ?? ''} onChange={(e) => setF({ ...f, birth_date: e.target.value })} error={errs.birth_date} />
        <Select label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          {Object.entries(CLIENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <Textarea label="Observações" value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} className="sm:col-span-2" />
        <div className="sm:col-span-2"><Toggle checked={!!f.whatsapp_opt_in} onChange={(v) => setF({ ...f, whatsapp_opt_in: v })} label="Aceita receber mensagens automáticas" description="Confirmações e lembretes via WhatsApp." /></div>
      </div>
    </Modal>
  )
}
