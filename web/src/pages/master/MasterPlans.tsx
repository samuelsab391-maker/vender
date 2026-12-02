import { useLayoutEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { money } from '../../lib/format'
import { Badge, Button, Card, ErrorState, Input, Loading, Modal, MoneyInput, PageHeader, Select, Textarea, Toggle, useToast } from '../../components/ui'
import { useMaster } from './MasterLayout'

export default function MasterPlans() {
  const me = useMaster().data
  const q = useQuery<any[]>({ queryKey: ['master-plans'], queryFn: () => api.get('/master/plans') })
  const [edit, setEdit] = useState<any>(null)
  if (q.isLoading || !me) return <Loading />
  if (q.error) return <ErrorState error={q.error} />
  return (
    <div>
      <PageHeader title="Planos e limites" subtitle="Preços, recursos e limites aplicados imediatamente às empresas de cada plano." actions={<Button onClick={() => setEdit({})}><Plus className="h-4 w-4" />Novo plano</Button>} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.data!.map((p) => (
          <Card key={p.id} className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div><p className="text-lg font-semibold">{p.name} <span className="text-xs muted">({p.code})</span></p><p className="text-2xl font-bold">{money(p.price_cents)}<span className="text-sm font-normal muted">/{p.interval === 'year' ? 'ano' : 'mês'}</span></p></div>
              <Button variant="ghost" size="sm" onClick={() => setEdit(p)} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {!p.active && <Badge className="bg-zinc-500/15 text-zinc-500">Inativo</Badge>}{!p.public && <Badge className="bg-amber-500/15 text-amber-600">Oculto</Badge>}
              <Badge className="bg-ink/5">{p.tenants} empresa(s)</Badge><Badge className="bg-ink/5">{p.trial_days} dias de avaliação</Badge>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {Object.entries(me.featureLabels).map(([k, l]) => <li key={k} className={p.features[k] ? '' : 'muted line-through'}>{l as string}</li>)}
            </ul>
            <ul className="mt-3 space-y-1 border-t border-ink/10 pt-3 text-xs muted">
              {Object.entries(me.limitLabels).map(([k, l]) => <li key={k} className="flex justify-between"><span>{l as string}</span><b className="text-ink">{Number(p.limits[k] ?? 0).toLocaleString('pt-BR')}</b></li>)}
            </ul>
          </Card>
        ))}
      </div>
      <PlanForm value={edit} onClose={() => setEdit(null)} onSaved={() => q.refetch()} labels={me} />
    </div>
  )
}

function PlanForm({ value, onClose, onSaved, labels }: { value: any; onClose: () => void; onSaved: () => void; labels: any }) {
  const toast = useToast()
  const [f, setF] = useState<any>(null)
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => {
    if (!value) return
    setErrs({})
    setF({
      code: value.code ?? '', name: value.name ?? '', description: value.description ?? '', price_cents: value.price_cents ?? 0, interval: value.interval ?? 'month',
      trial_days: value.trial_days ?? 14, active: value.active ?? true, public: value.public ?? true, sort: value.sort ?? 10,
      features: Object.fromEntries(Object.keys(labels.featureLabels).map((k) => [k, value.features?.[k] ?? false])),
      limits: Object.fromEntries(Object.keys(labels.limitLabels).map((k) => [k, value.limits?.[k] ?? 0])),
    })
  }, [value]) // eslint-disable-line
  async function save() {
    setBusy(true); setErrs({})
    try { if (value.id) await api.put(`/master/plans/${value.id}`, f); else await api.post('/master/plans', f); toast.success('Plano salvo.'); onSaved(); onClose() }
    catch (e) { if ((e as ApiError).fields) setErrs((e as ApiError).fields!); toast.fromError(e) } finally { setBusy(false) }
  }
  return (
    <Modal open={!!value && !!f} onClose={onClose} size="lg" title={value?.id ? `Editar plano ${value.name}` : 'Novo plano'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar plano</Button></>}>
      {f && <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} />
          <Input label="Código" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} error={errs.code} />
          <MoneyInput label="Preço" value={f.price_cents} onChange={(v) => setF({ ...f, price_cents: v })} />
          <Select label="Cobrança" value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value })}><option value="month">Mensal</option><option value="year">Anual</option></Select>
          <Input label="Dias de avaliação" type="number" value={f.trial_days} onChange={(e) => setF({ ...f, trial_days: Number(e.target.value) })} />
          <Input label="Ordem" type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: Number(e.target.value) })} />
          <Textarea label="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="sm:col-span-3" rows={2} />
        </div>
        <div className="flex flex-wrap gap-6"><Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Ativo" /><Toggle checked={f.public} onChange={(v) => setF({ ...f, public: v })} label="Visível no site" /></div>
        <div><p className="label">Recursos</p><div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(labels.featureLabels).map(([k, l]) => <Toggle key={k} checked={f.features[k]} onChange={(v) => setF({ ...f, features: { ...f.features, [k]: v } })} label={l as string} />)}
        </div></div>
        <div><p className="label">Limites</p><div className="grid gap-3 sm:grid-cols-3">
          {Object.entries(labels.limitLabels).map(([k, l]) => <Input key={k} label={l as string} type="number" min={0} value={f.limits[k]} onChange={(e) => setF({ ...f, limits: { ...f.limits, [k]: Number(e.target.value) } })} />)}
        </div></div>
      </div>}
    </Modal>
  )
}
