import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { api } from '../../lib/api'
import { fmtDate, money } from '../../lib/format'
import { Button, Card, ErrorState, Input, Loading, Modal, MoneyInput, PageHeader, Select, Tabs, useToast } from '../../components/ui'

const TZ = 'America/Sao_Paulo'
const SUB: Record<string, string> = { trialing: 'Avaliação', active: 'Ativa', past_due: 'Pendente', canceled: 'Cancelada' }

export default function MasterBilling() {
  const toast = useToast()
  const [tab, setTab] = useState<'assinaturas' | 'pagamentos'>('assinaturas')
  const subs = useQuery<any[]>({ queryKey: ['master-subs'], queryFn: () => api.get('/master/subscriptions') })
  const pays = useQuery<any[]>({ queryKey: ['master-pays'], queryFn: () => api.get('/master/payments') })
  const [editSub, setEditSub] = useState<any>(null)
  const [newPay, setNewPay] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  async function saveSub() {
    setBusy(true)
    try { await api.put(`/master/subscriptions/${editSub.id}`, { status: editSub.status, price_cents: editSub.price_cents, current_period_end: editSub.current_period_end?.slice(0, 10) || null }); toast.success('Assinatura atualizada.'); setEditSub(null); subs.refetch() }
    catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  async function savePay() {
    setBusy(true)
    try { await api.post('/master/payments', { ...newPay, period_start: newPay.period_start || null, period_end: newPay.period_end || null }); toast.success('Pagamento registrado.'); setNewPay(null); pays.refetch(); subs.refetch() }
    catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  return (
    <div>
      <PageHeader title="Assinaturas e pagamentos" subtitle="Gestão manual das cobranças (o gateway, quando configurado, atualiza automaticamente via webhook)."
        actions={<Button onClick={() => setNewPay({ tenant_id: '', amount_cents: 0, status: 'paid', method: 'pix', reference: '', period_start: '', period_end: '' })}><Plus className="h-4 w-4" />Registrar pagamento</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'assinaturas', label: 'Assinaturas' }, { value: 'pagamentos', label: 'Pagamentos' }]} />
      <Card className="mt-3 overflow-hidden">
        {tab === 'assinaturas' ? (subs.isLoading ? <Loading /> : subs.error ? <ErrorState error={subs.error} /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Empresa</th><th>Plano</th><th>Status</th><th>Valor</th><th>Vencimento</th><th>Gateway</th><th /></tr></thead>
            <tbody>{subs.data!.map((s) => (
              <tr key={s.id}><td>{s.tenant_name}</td><td>{s.plan_name}</td><td>{SUB[s.status]}</td><td>{money(s.price_cents)}</td>
                <td>{s.current_period_end ? fmtDate(s.current_period_end, TZ) : '—'}</td><td>{s.gateway}</td>
                <td><Button size="sm" variant="secondary" onClick={() => setEditSub({ ...s })}>Editar</Button></td></tr>
            ))}</tbody>
          </table></div>
        )) : (pays.isLoading ? <Loading /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Data</th><th>Empresa</th><th>Forma</th><th>Referência</th><th>Status</th><th className="text-right">Valor</th></tr></thead>
            <tbody>{pays.data!.map((p) => (
              <tr key={p.id}><td>{fmtDate(p.paid_at ?? p.created_at, TZ)}</td><td>{p.tenant_name}</td><td>{p.method}</td><td>{p.reference ?? '—'}</td><td>{p.status}</td><td className="text-right">{money(p.amount_cents)}</td></tr>
            ))}{!pays.data!.length && <tr><td colSpan={6} className="text-center muted">Nenhum pagamento registrado.</td></tr>}</tbody>
          </table></div>
        ))}
      </Card>
      <Modal open={!!editSub} onClose={() => setEditSub(null)} title={`Assinatura — ${editSub?.tenant_name}`} footer={<><Button variant="secondary" onClick={() => setEditSub(null)}>Cancelar</Button><Button onClick={saveSub} loading={busy}>Salvar</Button></>}>
        {editSub && <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Status" value={editSub.status} onChange={(e) => setEditSub({ ...editSub, status: e.target.value })}>{Object.entries(SUB).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <MoneyInput label="Valor mensal" value={editSub.price_cents} onChange={(v) => setEditSub({ ...editSub, price_cents: v })} />
          <Input label="Vencimento do período" type="date" value={editSub.current_period_end?.slice(0, 10) ?? ''} onChange={(e) => setEditSub({ ...editSub, current_period_end: e.target.value })} />
        </div>}
      </Modal>
      <Modal open={!!newPay} onClose={() => setNewPay(null)} title="Registrar pagamento de assinatura" footer={<><Button variant="secondary" onClick={() => setNewPay(null)}>Cancelar</Button><Button onClick={savePay} loading={busy} disabled={!newPay?.tenant_id}>Salvar</Button></>}>
        {newPay && <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Empresa" value={newPay.tenant_id} onChange={(e) => { const s = subs.data?.find((x) => x.tenant_id === e.target.value); setNewPay({ ...newPay, tenant_id: e.target.value, amount_cents: s?.price_cents ?? newPay.amount_cents }) }} className="sm:col-span-2">
            <option value="">Selecione...</option>{(subs.data ?? []).map((s) => <option key={s.tenant_id} value={s.tenant_id}>{s.tenant_name}</option>)}
          </Select>
          <MoneyInput label="Valor" value={newPay.amount_cents} onChange={(v) => setNewPay({ ...newPay, amount_cents: v })} />
          <Select label="Status" value={newPay.status} onChange={(e) => setNewPay({ ...newPay, status: e.target.value })}><option value="paid">Pago</option><option value="pending">Pendente</option><option value="failed">Falhou</option><option value="refunded">Estornado</option></Select>
          <Input label="Forma" value={newPay.method} onChange={(e) => setNewPay({ ...newPay, method: e.target.value })} />
          <Input label="Referência" value={newPay.reference} onChange={(e) => setNewPay({ ...newPay, reference: e.target.value })} />
          <Input label="Período de" type="date" value={newPay.period_start} onChange={(e) => setNewPay({ ...newPay, period_start: e.target.value })} />
          <Input label="Período até (renova a assinatura)" type="date" value={newPay.period_end} onChange={(e) => setNewPay({ ...newPay, period_end: e.target.value })} />
        </div>}
      </Modal>
    </div>
  )
}
