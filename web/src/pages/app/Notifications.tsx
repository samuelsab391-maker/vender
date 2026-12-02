import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MessageCircle } from 'lucide-react'
import { api } from '../../lib/api'
import { Card, ErrorState, Loading, PageHeader, SaveStatus, Textarea, useToast } from '../../components/ui'

const SAMPLE = { cliente: 'Maria', servico: 'Corte', profissional: 'Ana', data: '12/03/2027', hora: '14:30', empresa: 'Sua Empresa', link: 'https://...', codigo: 'ABC1234' }
const render = (b: string) => b.replace(/\{(\w+)\}/g, (m, k) => (SAMPLE as any)[k] ?? m)
const ORDER = ['confirmation', 'reminder', 'reschedule', 'cancellation', 'thanks']
const VAR_LABELS: Record<string, string> = {
  cliente: 'nome do cliente', servico: 'serviço', profissional: 'profissional', data: 'data', hora: 'horário',
  empresa: 'nome da empresa', link: 'link da página de agendamento', codigo: 'código do agendamento',
}

/** Textos das mensagens enviadas pelo WhatsApp a partir de cada agendamento (botão "Enviar mensagem pelo WhatsApp"). */
export default function Notifications() {
  const q = useQuery<any>({ queryKey: ['notifications'], queryFn: () => api.get('/app/notifications') })
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  return (
    <div className="space-y-6">
      <PageHeader title="Mensagens do WhatsApp" subtitle="Personalize os textos que você envia aos clientes pelo WhatsApp." />
      <Card className="flex gap-3 p-4 text-sm">
        <MessageCircle className="h-5 w-5 shrink-0 text-emerald-600" />
        <p>
          Na <b>Agenda</b>, abra um agendamento e use <b>“Enviar mensagem pelo WhatsApp”</b>. O WhatsApp abre com a mensagem
          já preenchida com os dados do cliente — é só tocar em enviar. As alterações abaixo são salvas automaticamente.
        </p>
      </Card>
      <div>
        <p className="mb-3 text-sm muted">
          Palavras entre chaves são trocadas automaticamente:{' '}
          {d.variables.map((v: string) => <span key={v} className="mr-2 inline-block"><code className="rounded bg-ink/5 px-1 text-xs">{`{${v}}`}</code> {VAR_LABELS[v] ?? v}</span>)}
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {[...d.templates].sort((a: any, b: any) => ORDER.indexOf(a.event) - ORDER.indexOf(b.event)).map((t: any) => <TemplateCard key={t.event} t={t} label={d.events[t.event]} />)}
        </div>
      </div>
    </div>
  )
}

function TemplateCard({ t, label }: { t: any; label: string }) {
  const toast = useToast()
  const [body, setBody] = useState<string>(t.body)
  const [state, setState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [first, setFirst] = useState(true)
  // Salvamento automático com debounce
  useEffect(() => {
    if (first) { setFirst(false); return }
    setState('dirty')
    const h = setTimeout(async () => {
      if (body.trim().length < 5) return setState('error')
      setState('saving')
      try { await api.put(`/app/notifications/templates/${t.event}`, { enabled: true, body, wa_template_name: null }); setState('saved') }
      catch (e) { setState('error'); toast.fromError(e) }
    }, 900)
    return () => clearTimeout(h)
  }, [body]) // eslint-disable-line
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2"><p className="font-medium">{label}</p><SaveStatus state={state} /></div>
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} aria-label={`Texto: ${label}`} />
      <div>
        <p className="mb-1 text-xs muted">Exemplo de como o cliente recebe:</p>
        <p className="rounded-brand-sm bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800">{render(body)}</p>
      </div>
    </Card>
  )
}
