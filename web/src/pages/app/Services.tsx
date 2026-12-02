import { useLayoutEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Clock, Pencil, Plus, Scissors, Tags, Trash2 } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useCategories, useServices, useStaff } from '../../lib/queries'
import { duration, money } from '../../lib/format'
import type { Service } from '../../lib/types'
import {
  Avatar, Badge, Button, Card, ConfirmDialog, cx, Empty, ErrorState, IconButton, ImageUpload, Input, Loading, Modal, MoneyInput, PageHeader, Select, Textarea, Toggle, useToast,
} from '../../components/ui'

export default function Services() {
  const q = useServices()
  const cats = useCategories()
  const [edit, setEdit] = useState<Partial<Service> | null>(null)
  const [catsOpen, setCatsOpen] = useState(false)
  const [filter, setFilter] = useState('all')
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const list = (q.data ?? []).filter((s) => filter === 'all' || (filter === 'active' ? s.active : !s.active))
  const groups = new Map<string, Service[]>()
  for (const s of list) {
    const k = s.category_name ?? 'Sem categoria'
    groups.set(k, [...(groups.get(k) ?? []), s])
  }
  return (
    <div>
      <PageHeader title="Serviços" subtitle="Defina preços, duração e quem realiza cada serviço."
        actions={<>
          <Button variant="secondary" onClick={() => setCatsOpen(true)}><Tags className="h-4 w-4" />Categorias</Button>
          <Button onClick={() => setEdit({})}><Plus className="h-4 w-4" />Novo serviço</Button>
        </>} />
      <div className="mb-4 flex gap-2">
        {[['all', 'Todos'], ['active', 'Ativos'], ['inactive', 'Inativos']].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} className={cx('rounded-full px-3 py-1 text-sm', filter === v ? 'bg-brand text-white' : 'bg-ink/5')}>{l}</button>
        ))}
      </div>
      {!list.length ? (
        <Card><Empty icon={<Scissors className="h-6 w-6" />} title="Nenhum serviço" text="Cadastre os serviços que sua empresa oferece. Eles aparecem na página de agendamento." action={<Button onClick={() => setEdit({})}>Cadastrar serviço</Button>} /></Card>
      ) : [...groups].map(([name, items]) => (
        <div key={name} className="mb-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide muted">{name}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((s) => (
              <Card key={s.id} className={cx('flex gap-3 p-4', !s.active && 'opacity-60')}>
                {s.image_url ? <img src={s.image_url} alt="" className="h-16 w-16 shrink-0 rounded-brand-sm object-cover" />
                  : <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-brand-sm bg-brand/10 text-brand"><Scissors className="h-6 w-6" /></div>}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate font-semibold">{s.name}</p>
                    <IconButton label="Editar" onClick={() => setEdit(s)} className="-mr-2 -mt-2"><Pencil className="h-4 w-4" /></IconButton>
                  </div>
                  <p className="flex items-center gap-3 text-sm"><b className="text-brand">{money(s.price_cents)}</b><span className="inline-flex items-center gap-1 muted"><Clock className="h-3.5 w-3.5" />{duration(s.duration_min)}</span></p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {!s.active && <Badge className="bg-zinc-500/15 text-zinc-500">Inativo</Badge>}
                    {!s.bookable_online && <Badge className="bg-amber-500/15 text-amber-600">Só no painel</Badge>}
                    {!s.staff_ids.length && <Badge className="bg-red-500/15 text-red-600">Sem profissional</Badge>}
                    {s.staff_ids.length > 0 && <Badge className="bg-ink/5">{s.staff_ids.length} profissional(is)</Badge>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      ))}
      <ServiceForm value={edit} onClose={() => setEdit(null)} categories={cats.data ?? []} />
      <CategoriesModal open={catsOpen} onClose={() => setCatsOpen(false)} />
    </div>
  )
}

function ServiceForm({ value, onClose, categories }: { value: Partial<Service> | null; onClose: () => void; categories: { id: string; name: string }[] }) {
  const qc = useQueryClient()
  const toast = useToast()
  const staff = useStaff().data ?? []
  const [f, setF] = useState<any>({})
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState(false)
  useLayoutEffect(() => {
    if (!value) return
    setErrs({})
    setF({
      name: value.name ?? '', description: value.description ?? '', image_url: value.image_url ?? null, price_cents: value.price_cents ?? 0,
      duration_min: value.duration_min ?? 30, category_id: value.category_id ?? '', active: value.active ?? true,
      bookable_online: value.bookable_online ?? true, sort: value.sort ?? 0,
      staff_ids: value.staff_ids ?? (staff.length === 1 ? [staff[0].id] : []),
    })
  }, [value]) // eslint-disable-line
  const done = () => { qc.invalidateQueries({ queryKey: ['services'] }); qc.invalidateQueries({ queryKey: ['staff'] }); onClose() }
  async function save() {
    setBusy(true); setErrs({})
    try {
      const body = { ...f, category_id: f.category_id || null, duration_min: Number(f.duration_min) }
      if (value?.id) await api.put(`/app/services/${value.id}`, body); else await api.post('/app/services', body)
      toast.success('Serviço salvo.'); done()
    } catch (e) { const err = e as ApiError; if (err.fields) setErrs(err.fields); toast.fromError(e) } finally { setBusy(false) }
  }
  async function remove() {
    try { const r = await api.del(`/app/services/${value!.id}`); toast.success(r.deleted ? 'Serviço excluído.' : 'Serviço com histórico foi desativado.'); setDel(false); done() } catch (e) { toast.fromError(e) }
  }
  const toggleStaff = (id: string) => setF((x: any) => { const l: string[] = x.staff_ids ?? []; return { ...x, staff_ids: l.includes(id) ? l.filter((y) => y !== id) : [...l, id] } })
  return (
    <Modal open={!!value} onClose={onClose} size="lg" title={value?.id ? 'Editar serviço' : 'Novo serviço'}
      footer={<>
        {value?.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setDel(true)}><Trash2 className="h-4 w-4" />Excluir</Button>}
        <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button>
      </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome do serviço" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} className="sm:col-span-2" />
        <MoneyInput label="Preço" value={f.price_cents ?? 0} onChange={(v) => setF({ ...f, price_cents: v })} error={errs.price_cents} />
        <Select label="Duração" value={f.duration_min} onChange={(e) => setF({ ...f, duration_min: Number(e.target.value) })} error={errs.duration_min}>
          {[5, 10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360, 480].map((m) => <option key={m} value={m}>{duration(m)}</option>)}
          {f.duration_min && ![5, 10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360, 480].includes(f.duration_min) && <option value={f.duration_min}>{duration(f.duration_min)}</option>}
        </Select>
        <Select label="Categoria" value={f.category_id ?? ''} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
          <option value="">Sem categoria</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Input label="Ordem de exibição" type="number" value={f.sort ?? 0} onChange={(e) => setF({ ...f, sort: Number(e.target.value) })} />
        <Textarea label="Descrição" value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} className="sm:col-span-2" />
        <div className="sm:col-span-2"><ImageUpload label="Imagem" aspect="wide" value={f.image_url} onChange={(v) => setF({ ...f, image_url: v })} /></div>
        <div className="sm:col-span-2">
          <span className="label">Profissionais habilitados</span>
          {!staff.length ? <p className="text-sm muted">Cadastre profissionais em Equipe.</p> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {staff.map((s) => (
                <label key={s.id} className={cx('flex cursor-pointer items-center gap-3 rounded-brand-sm border p-2 transition', f.staff_ids?.includes(s.id) ? 'border-brand bg-brand/5' : 'border-ink/10')}>
                  <input type="checkbox" checked={f.staff_ids?.includes(s.id) ?? false} onChange={() => toggleStaff(s.id)} className="accent-[rgb(var(--primary))]" />
                  <Avatar name={s.name} src={s.photo_url} color={s.color} size={28} />
                  <span className="truncate text-sm">{s.name}{!s.active && ' (inativo)'}</span>
                </label>
              ))}
            </div>
          )}
          {f.staff_ids?.length === 0 && <p className="mt-1 text-xs text-amber-600">Sem profissionais habilitados o serviço não pode ser agendado.</p>}
        </div>
        <Toggle checked={!!f.active} onChange={(v) => setF({ ...f, active: v })} label="Ativo" />
        <Toggle checked={!!f.bookable_online} onChange={(v) => setF({ ...f, bookable_online: v })} label="Disponível na página online" />
      </div>
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={remove} danger title="Excluir serviço" confirmLabel="Excluir"
        text="Serviços com agendamentos no histórico são apenas desativados." />
    </Modal>
  )
}

function CategoriesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const cats = useCategories()
  const [name, setName] = useState('')
  const refresh = () => { qc.invalidateQueries({ queryKey: ['categories'] }); qc.invalidateQueries({ queryKey: ['services'] }) }
  async function add() {
    try { await api.post('/app/services/categories', { name }); setName(''); refresh() } catch (e) { toast.fromError(e) }
  }
  async function rename(id: string, n: string) { try { await api.put(`/app/services/categories/${id}`, { name: n }); refresh() } catch (e) { toast.fromError(e) } }
  async function remove(id: string) { try { await api.del(`/app/services/categories/${id}`); refresh() } catch (e) { toast.fromError(e) } }
  return (
    <Modal open={open} onClose={onClose} title="Categorias de serviços" size="sm">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add() }}>
        <input className="input" placeholder="Nova categoria" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit">Adicionar</Button>
      </form>
      <ul className="mt-4 space-y-2">
        {(cats.data ?? []).map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <input className="input" defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && e.target.value.trim() && rename(c.id, e.target.value)} />
            <IconButton label="Excluir categoria" onClick={() => remove(c.id)}><Trash2 className="h-4 w-4 text-red-500" /></IconButton>
          </li>
        ))}
        {!cats.data?.length && <p className="text-sm muted">Nenhuma categoria.</p>}
      </ul>
    </Modal>
  )
}
