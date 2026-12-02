import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ExternalLink, Lock, Send } from 'lucide-react'
import { api } from '../../lib/api'
import { useSession } from '../../lib/auth'
import { fmtDateTime, phoneMask, typingPhone } from '../../lib/format'
import { Badge, Button, Card, ErrorState, Input, Loading, PageHeader, SaveStatus, Select, Textarea, Toggle, useToast } from '../../components/ui'

const SAMPLE = { cliente: 'Maria', servico: 'Corte', profissional: 'Ana', data: '12/03/2027', hora: '14:30', empresa: 'Sua Empresa', link: 'https://...', codigo: 'ABC1234' }
const render = (b: string) => b.replace(/\{(\w+)\}/g, (m, k) => (SAMPLE as any)[k] ?? m)

export default function Notifications() {
  const { tz, feature } = useSession()
  const q = useQuery<any>({ queryKey: ['notifications'], queryFn: () => api.get('/app/notifications') })
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  return (
    <div className="space-y-6">
      <PageHeader title="Notificações e WhatsApp" subtitle="Mensagens automáticas pela API oficial do WhatsApp Business (Meta Cloud API)." />
      {feature('notifications') ? <WhatsAppConfig cfg={d.whatsapp} onSaved={() => q.refetch()} /> : (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3"><Lock className="h-5 w-5 shrink-0 text-brand" /><div><p className="font-semibold">Envio automático disponível no plano Profissional</p>
            <p className="text-sm muted">No seu plano você pode editar os modelos e enviá-los manualmente pelo WhatsApp a partir de cada agendamento.</p></div></div>
          <Link to="/app/assinatura" className="btn btn-primary">Ver planos</Link>
        </Card>
      )}
      <div>
        <h2 className="mb-1 font-semibold">Modelos de mensagem</h2>
        <p className="mb-3 text-sm muted">Variáveis: {d.variables.map((v: string) => <code key={v} className="mx-0.5 rounded bg-ink/5 px-1 text-xs">{`{${v}}`}</code>)}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          {d.templates.map((t: any) => <TemplateCard key={t.event} t={t} label={d.events[t.event]} />)}
        </div>
      </div>
      <Card className="overflow-hidden">
        <p className="border-b border-ink/10 px-4 py-3 font-semibold">Histórico de envios automáticos</p>
        {!d.log.length ? <p className="px-4 py-6 text-sm muted">Nenhuma mensagem automática registrada.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Data</th><th>Evento</th><th>Cliente</th><th>Destino</th><th>Status</th></tr></thead>
            <tbody>{d.log.map((n: any) => (
              <tr key={n.id}><td className="whitespace-nowrap">{fmtDateTime(n.created_at, tz)}</td><td>{d.events[n.event] ?? n.event}</td><td>{n.client_name ?? '—'}</td><td className="whitespace-nowrap">{phoneMask(n.recipient)}</td>
                <td title={n.error ?? ''}>{n.status === 'sent' ? <Badge className="bg-emerald-500/15 text-emerald-600">Enviada</Badge> : n.status === 'failed' ? <Badge className="bg-red-500/15 text-red-600">Falhou</Badge> : <Badge className="bg-zinc-500/15 text-zinc-500">Não enviada</Badge>}
                  {n.error && <p className="mt-1 max-w-xs text-xs text-red-500">{n.error}</p>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  )
}

function WhatsAppConfig({ cfg, onSaved }: { cfg: any; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ enabled: !!cfg.enabled, phone_number_id: cfg.phone_number_id ?? '', access_token: '', reminder_hours: cfg.reminder_hours ?? 24 })
  const [busy, setBusy] = useState(false)
  const [testPhone, setTestPhone] = useState('')
  const [testing, setTesting] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await api.put('/app/notifications/whatsapp', { ...f, phone_number_id: f.phone_number_id || null, access_token: f.access_token || undefined })
      toast.success('Configuração salva.'); setF({ ...f, access_token: '' }); onSaved()
    } catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  async function test() {
    setTesting(true)
    try { await api.post('/app/notifications/whatsapp/test', { phone: testPhone }); toast.success('Mensagem de teste aceita pela Meta.') } catch (e) { toast.fromError(e) } finally { setTesting(false) }
  }
  const connected = cfg.enabled && cfg.has_token && cfg.phone_number_id
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Conexão WhatsApp Business (Cloud API)</h2>
        {connected ? <Badge className="bg-emerald-500/15 text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />Configurado</Badge>
          : <Badge className="bg-amber-500/15 text-amber-600"><AlertTriangle className="h-3.5 w-3.5" />Não configurado — nenhuma mensagem automática é enviada</Badge>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Input label="Phone Number ID" value={f.phone_number_id} onChange={(e) => setF({ ...f, phone_number_id: e.target.value.replace(/\D/g, '') })} hint="Meta for Developers › WhatsApp › Configuração da API" />
        <Input label="Token de acesso permanente" type="password" value={f.access_token} onChange={(e) => setF({ ...f, access_token: e.target.value })}
          placeholder={cfg.has_token ? '•••••••• (salvo — preencha para trocar)' : 'Token do usuário do sistema'} hint="Armazenado criptografado (AES-256-GCM)." autoComplete="off" />
        <Select label="Enviar lembrete com antecedência de" value={f.reminder_hours} onChange={(e) => setF({ ...f, reminder_hours: Number(e.target.value) })}>
          {[2, 3, 6, 12, 24, 48].map((h) => <option key={h} value={h}>{h} horas</option>)}
        </Select>
        <div className="md:pt-7"><Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Ativar envios automáticos" /></div>
      </div>
      <div className="mt-4 rounded-brand-sm bg-ink/[.04] p-3 text-xs muted">
        Mensagens iniciadas pela empresa fora da janela de 24h exigem <b>templates aprovados pela Meta</b>. Informe o nome do template em cada modelo abaixo
        (o template deve ter 6 variáveis na ordem: cliente, serviço, profissional, data, hora, empresa). Sem template, o texto é enviado como mensagem comum,
        que a Meta só entrega se o cliente tiver conversado com o seu número nas últimas 24h. Falhas são registradas no histórico com a resposta da Meta.{' '}
        <a href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand">Guia oficial <ExternalLink className="h-3 w-3" /></a>
      </div>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-end gap-2">
          <Input label="Testar envio para" value={testPhone} onChange={(e) => setTestPhone(typingPhone(e.target.value))} placeholder="(11) 90000-0000" />
          <Button variant="secondary" onClick={test} loading={testing} disabled={!cfg.has_token || !testPhone}><Send className="h-4 w-4" />Testar</Button>
        </div>
        <Button onClick={save} loading={busy}>Salvar conexão</Button>
      </div>
    </Card>
  )
}

function TemplateCard({ t, label }: { t: any; label: string }) {
  const toast = useToast()
  const [f, setF] = useState({ enabled: t.enabled, body: t.body, wa_template_name: t.wa_template_name ?? '', wa_template_lang: t.wa_template_lang ?? 'pt_BR' })
  const [state, setState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [first, setFirst] = useState(true)
  // Salvamento automático com debounce
  useEffect(() => {
    if (first) { setFirst(false); return }
    setState('dirty')
    const h = setTimeout(async () => {
      if (f.body.trim().length < 5) return setState('error')
      setState('saving')
      try { await api.put(`/app/notifications/templates/${t.event}`, f); setState('saved') } catch (e) { setState('error'); toast.fromError(e) }
    }, 900)
    return () => clearTimeout(h)
  }, [f]) // eslint-disable-line
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2"><Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={label} /><SaveStatus state={state} /></div>
      <Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={3} aria-label={`Texto: ${label}`} />
      <p className="rounded-brand-sm bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">{render(f.body)}</p>
      <div className="grid grid-cols-[1fr_110px] gap-2">
        <Input label="Template aprovado (opcional)" value={f.wa_template_name} onChange={(e) => setF({ ...f, wa_template_name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} placeholder="ex.: confirmacao_agendamento" />
        <Input label="Idioma" value={f.wa_template_lang} onChange={(e) => setF({ ...f, wa_template_lang: e.target.value })} />
      </div>
    </Card>
  )
}
