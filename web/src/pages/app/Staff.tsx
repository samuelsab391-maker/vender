import { useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Lock, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { useServices, useStaff } from '../../lib/queries'
import { phoneMask, typingPhone, WEEKDAYS_SHORT } from '../../lib/format'
import type { Interval, Staff } from '../../lib/types'
import { HoursEditor } from '../../components/HoursEditor'
import {
  Avatar, Badge, Button, Card, ColorField, ConfirmDialog, cx, Empty, ErrorState, ImageUpload, Input, Loading, Modal, PageHeader, Tabs, Textarea, Toggle, useToast,
} from '../../components/ui'

export default function StaffPage() {
  const { me, feature } = useSession()
  const q = useStaff()
  const [edit, setEdit] = useState<Partial<Staff> | null>(null)
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const list = q.data ?? []
  const max = me.plan.limits.max_staff
  const activeCount = list.filter((s) => s.active).length
  const atLimit = activeCount >= max
  return (
    <div>
      <PageHeader title="Equipe e horários" subtitle={`${activeCount} de ${max} profissional(is) ativo(s) no plano ${me.plan.name}`}
        actions={atLimit
          ? <Link to="/app/assinatura" className="btn btn-secondary"><Lock className="h-4 w-4" />{feature('staff') ? 'Limite atingido — ampliar plano' : 'Equipe disponível no plano Profissional'}</Link>
          : <Button onClick={() => setEdit({})}><Plus className="h-4 w-4" />Novo profissional</Button>} />
      {!list.length ? <Card><Empty icon={<Users className="h-6 w-6" />} title="Nenhum profissional" /></Card> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => {
            const days = [...new Set(s.hours.map((h) => h.weekday))].sort()
            return (
              <Card key={s.id} className={cx('p-4', !s.active && 'opacity-60')}>
                <div className="flex items-start gap-3">
                  <Avatar name={s.name} src={s.photo_url} color={s.color} size={48} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{s.name}</p>
                    <p className="truncate text-sm muted">{s.specialty || 'Sem especialidade'}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {!s.active && <Badge className="bg-zinc-500/15 text-zinc-500">Inativo</Badge>}
                      {s.user_id && <Badge className="bg-brand/10 text-brand">Tem acesso</Badge>}
                      <Badge className="bg-ink/5">{s.service_ids.length} serviço(s)</Badge>
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setEdit(s)} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
                </div>
                <div className="mt-3 flex items-center gap-1 text-xs muted">
                  <CalendarDays className="h-3.5 w-3.5" />
                  {days.length ? days.map((d) => WEEKDAYS_SHORT[d]).join(', ') : 'Segue o horário da empresa'}
                </div>
              </Card>
            )
          })}
        </div>
      )}
      <StaffForm value={edit} onClose={() => setEdit(null)} />
    </div>
  )
}

// Cores distintas para diferenciar profissionais na agenda
const STAFF_COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316']

function toMap(hours: Staff['hours']) {
  const m: Record<string, Interval[]> = {}
  for (const h of hours) (m[h.weekday] ??= []).push({ start: h.start, end: h.end })
  return m
}

function StaffForm({ value, onClose }: { value: Partial<Staff> | null; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { me } = useSession()
  const services = useServices().data ?? []
  const staffCount = useStaff().data?.length ?? 0
  const [tab, setTab] = useState<'dados' | 'servicos' | 'horarios'>('dados')
  const [f, setF] = useState<any>({})
  const [custom, setCustom] = useState(false)
  const [hours, setHours] = useState<Record<string, Interval[]>>({})
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState(false)
  useLayoutEffect(() => {
    if (!value) return
    setTab('dados'); setErrs({})
    setF({
      name: value.name ?? '', specialty: value.specialty ?? '', bio: value.bio ?? '', email: value.email ?? '',
      phone: value.phone ? phoneMask(value.phone) : '', photo_url: value.photo_url ?? null, color: value.color ?? STAFF_COLORS[staffCount % STAFF_COLORS.length],
      active: value.active ?? true, bookable_online: value.bookable_online ?? true, sort: value.sort ?? 0, service_ids: value.service_ids ?? [],
    })
    const has = !!value.hours?.length
    setCustom(has)
    setHours(has ? toMap(value.hours!) : me.tenant.settings.hours)
  }, [value]) // eslint-disable-line

  async function save() {
    setBusy(true); setErrs({})
    try {
      const body = { ...f, phone: value?.phone && f.phone === phoneMask(value.phone) ? value.phone : f.phone }
      const saved = value?.id ? await api.put(`/app/staff/${value.id}`, body) : await api.post('/app/staff', body)
      const list = custom ? Object.entries(hours).flatMap(([d, ivs]) => ivs.map((i) => ({ weekday: Number(d), start: i.start, end: i.end }))) : []
      await api.put(`/app/staff/${saved.id}/hours`, { hours: list })
      toast.success('Profissional salvo.')
      qc.invalidateQueries({ queryKey: ['staff'] }); qc.invalidateQueries({ queryKey: ['services'] }); qc.invalidateQueries({ queryKey: ['slots'] })
      onClose()
    } catch (e) {
      const err = e as ApiError
      if (err.fields) { setErrs(err.fields); setTab('dados') }
      toast.fromError(e)
    } finally { setBusy(false) }
  }
  async function remove() {
    try {
      const r = await api.del(`/app/staff/${value!.id}`)
      toast.success(r.deleted ? 'Profissional excluído.' : 'Profissional com histórico foi desativado.')
      qc.invalidateQueries({ queryKey: ['staff'] }); setDel(false); onClose()
    } catch (e) { toast.fromError(e) }
  }
  const toggle = (id: string) => setF((x: any) => { const l: string[] = x.service_ids ?? []; return { ...x, service_ids: l.includes(id) ? l.filter((y) => y !== id) : [...l, id] } })

  return (
    <Modal open={!!value} onClose={onClose} size="lg" title={value?.id ? value.name : 'Novo profissional'}
      footer={<>
        {value?.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setDel(true)}><Trash2 className="h-4 w-4" />Excluir</Button>}
        <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button>
      </>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'dados', label: 'Dados' }, { value: 'servicos', label: `Serviços (${f.service_ids?.length ?? 0})` }, { value: 'horarios', label: 'Horários' }]} />
      <div className="mt-4">
        {tab === 'dados' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><ImageUpload label="Foto" value={f.photo_url} onChange={(v) => setF({ ...f, photo_url: v })} /></div>
            <Input label="Nome" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} />
            <Input label="Especialidade" value={f.specialty ?? ''} onChange={(e) => setF({ ...f, specialty: e.target.value })} />
            <Input label="E-mail" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
            <Input label="Telefone" value={f.phone ?? ''} onChange={(e) => setF({ ...f, phone: typingPhone(e.target.value) })} error={errs.phone} />
            <Textarea label="Apresentação (página pública)" value={f.bio ?? ''} onChange={(e) => setF({ ...f, bio: e.target.value })} className="sm:col-span-2" />
            <ColorField label="Cor na agenda" value={f.color ?? '#6366f1'} onChange={(v) => setF({ ...f, color: v })} />
            <Input label="Ordem de exibição" type="number" value={f.sort ?? 0} onChange={(e) => setF({ ...f, sort: Number(e.target.value) })} />
            <Toggle checked={!!f.active} onChange={(v) => setF({ ...f, active: v })} label="Ativo" />
            <Toggle checked={!!f.bookable_online} onChange={(v) => setF({ ...f, bookable_online: v })} label="Aparece na página online" />
            <p className="text-xs muted sm:col-span-2">Para dar acesso ao sistema, crie um usuário em <Link to="/app/usuarios" className="text-brand underline">Usuários e permissões</Link> e vincule a este profissional.</p>
          </div>
        )}
        {tab === 'servicos' && (
          !services.length ? <p className="text-sm muted">Nenhum serviço cadastrado.</p> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {services.map((s) => (
                <label key={s.id} className={cx('flex cursor-pointer items-center gap-3 rounded-brand-sm border p-3 transition', f.service_ids?.includes(s.id) ? 'border-brand bg-brand/5' : 'border-ink/10')}>
                  <input type="checkbox" checked={f.service_ids?.includes(s.id) ?? false} onChange={() => toggle(s.id)} className="accent-[rgb(var(--primary))]" />
                  <span className="truncate text-sm">{s.name}</span>
                </label>
              ))}
            </div>
          )
        )}
        {tab === 'horarios' && (
          <div className="space-y-4">
            <Toggle checked={custom} onChange={(v) => { setCustom(v); if (v && !Object.keys(hours).length) setHours(me.tenant.settings.hours) }}
              label="Horário individual" description="Desligado: segue o horário de funcionamento da empresa. O expediente individual sempre fica dentro do horário da empresa." />
            {custom && <HoursEditor value={hours} onChange={setHours} />}
            <p className="text-xs muted">Para folgas e compromissos pontuais use “Bloquear horário” na Agenda.</p>
          </div>
        )}
      </div>
      <ConfirmDialog open={del} onClose={() => setDel(false)} onConfirm={remove} danger title="Excluir profissional" confirmLabel="Excluir"
        text="Profissionais com histórico de atendimentos são apenas desativados." />
    </Modal>
  )
}
