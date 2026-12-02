import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, Plus, Search, ShoppingCart } from 'lucide-react'
import { api, ApiError, qs } from '../../lib/api'
import { fmtDateTime } from '../../lib/format'
import { Badge, Button, Card, Empty, ErrorState, Input, Loading, Modal, PageHeader, useToast } from '../../components/ui'
import { useMaster } from './MasterLayout'

const TZ = 'America/Sao_Paulo'
const STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Aprovada', cls: 'bg-emerald-500/15 text-emerald-600' },
  refunded: { label: 'Reembolsada', cls: 'bg-amber-500/15 text-amber-600' },
  chargedback: { label: 'Chargeback', cls: 'bg-red-500/15 text-red-600' },
}

export default function MasterSales() {
  const me = useMaster().data
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [deb, setDeb] = useState('')
  const [manual, setManual] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDeb(search), 300); return () => clearTimeout(t) }, [search])
  const q = useQuery<any[]>({ queryKey: ['master-purchases', deb], queryFn: () => api.get(`/master/purchases${qs({ search: deb })}`) })
  const webhookUrl = `${window.location.origin}/api/webhooks/kiwify`
  const rows = q.data ?? []
  const paid = rows.filter((p) => p.status === 'paid')
  return (
    <div className="space-y-6">
      <PageHeader title="Vendas" subtitle="Compras recebidas da Kiwify. Cada compra aprovada libera o cadastro de uma empresa para o e-mail do comprador."
        actions={<Button onClick={() => setManual(true)}><Plus className="h-4 w-4" />Liberar acesso manualmente</Button>} />

      {me && !me.integrations.kiwify && (
        <Card className="space-y-2 border-amber-500/40 p-4 text-sm">
          <p className="font-semibold text-amber-700">Kiwify ainda não conectada</p>
          <p>Na Kiwify, vá em <b>Apps → Webhooks → Criar webhook</b>, cole a URL abaixo e marque os eventos <b>Compra aprovada</b>, <b>Compra reembolsada</b> e <b>Chargeback</b>.
            Depois copie o <b>token</b> gerado e cadastre na Vercel como a variável <code>KIWIFY_WEBHOOK_TOKEN</code> (e faça um novo deploy).</p>
        </Card>
      )}
      <Card className="flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><p className="font-medium">URL do webhook para a Kiwify</p><code className="break-all text-xs">{webhookUrl}</code></div>
        <Button variant="secondary" size="sm" onClick={() => { navigator.clipboard.writeText(webhookUrl); toast.success('URL copiada.') }}><Copy className="h-4 w-4" />Copiar</Button>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs uppercase muted">Aprovadas</p><p className="text-2xl font-bold">{paid.length}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase muted">Contas criadas</p><p className="text-2xl font-bold">{paid.filter((p) => p.tenant_id).length}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase muted">Aguardando cadastro</p><p className="text-2xl font-bold">{paid.filter((p) => !p.tenant_id).length}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase muted">Reembolsos/chargebacks</p><p className="text-2xl font-bold">{rows.length - paid.length}</p></Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-ink/10 p-3">
          <div className="relative max-w-md"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
            <input className="input pl-9" placeholder="E-mail, nome ou nº do pedido" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState error={q.error} /> : !rows.length ? (
          <Empty icon={<ShoppingCart className="h-6 w-6" />} title="Nenhuma venda registrada" text="As compras aparecem aqui assim que a Kiwify enviar o aviso." />
        ) : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Data</th><th>Comprador</th><th>Pedido</th><th>Status</th><th>Empresa criada</th></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap">{fmtDateTime(p.created_at, TZ)}</td>
                <td><p className="font-medium">{p.customer_name ?? '—'}</p><p className="text-xs muted">{p.email ?? 'e-mail não informado'}</p></td>
                <td className="text-xs">{p.provider === 'manual' ? 'Liberação manual' : p.order_id}</td>
                <td><Badge className={STATUS[p.status].cls}>{STATUS[p.status].label}</Badge></td>
                <td>{p.tenant_id ? <Link to={`/master/empresas/${p.tenant_id}`} className="text-brand">{p.tenant_name}</Link> : <span className="muted">Ainda não cadastrou</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      <ManualRelease open={manual} onClose={() => setManual(false)} onSaved={() => q.refetch()} />
    </div>
  )
}

function ManualRelease({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ email: '', customer_name: '', note: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setErrs({})
    try { await api.post('/master/purchases', f); toast.success('Acesso liberado para este e-mail.'); setF({ email: '', customer_name: '', note: '' }); onSaved(); onClose() }
    catch (e) { if ((e as ApiError).fields) setErrs((e as ApiError).fields!); toast.fromError(e) } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Liberar acesso manualmente" size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Liberar</Button></>}>
      <div className="space-y-4">
        <p className="text-sm muted">Use quando o cliente pagou mas usou outro e-mail, ou para vendas feitas fora da Kiwify. O e-mail abaixo poderá criar uma empresa em /cadastro.</p>
        <Input label="E-mail do cliente" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} />
        <Input label="Nome (opcional)" value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} />
        <Input label="Observação (opcional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
    </Modal>
  )
}
