import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CalendarCheck2 } from 'lucide-react'
import { api } from '../../lib/api'
import { fmtLongDate, fmtTime, money, STATUS } from '../../lib/format'
import { applyDocumentBrand } from '../../lib/theme'
import { ThemeRoot } from '../../components/ThemeRoot'
import { Badge, ConfirmDialog, ErrorState, Loading, Button, useToast } from '../../components/ui'

export default function ManageBooking() {
  const { slug, code } = useParams()
  const [sp] = useSearchParams()
  const token = sp.get('t') ?? ''
  const toast = useToast()
  const company = useQuery<any>({ queryKey: ['public', slug], queryFn: () => api.get(`/public/${slug}`) })
  const q = useQuery<any>({ queryKey: ['pub-appt', code, token], queryFn: () => api.get(`/public/${slug}/appointments/${code}?token=${encodeURIComponent(token)}`) })
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (company.data) applyDocumentBrand(company.data.name, company.data.branding) }, [company.data])
  if (company.isLoading || q.isLoading) return <Loading />
  if (company.error) return <ErrorState error={company.error} />
  const t = company.data
  async function cancel() {
    setBusy(true)
    try { await api.post(`/public/${slug}/appointments/${code}/cancel`, { token }); toast.success('Agendamento cancelado.'); setConfirm(false); q.refetch() } catch (e) { toast.fromError(e) } finally { setBusy(false) }
  }
  const a = q.data
  return (
    <ThemeRoot branding={t.branding} className="min-h-dvh">
      <div className="mx-auto max-w-md px-4 py-10">
        <Link to={`/empresa/${slug}`} className="mb-6 inline-flex items-center gap-1 text-sm muted"><ArrowLeft className="h-4 w-4" />{t.name}</Link>
        {q.error ? <ErrorState error={q.error} /> : (
          <div className="card p-6">
            <div className="flex items-start justify-between gap-2">
              <CalendarCheck2 className="h-8 w-8 text-brand" />
              <Badge className={STATUS[a.status].cls}>{STATUS[a.status].label}</Badge>
            </div>
            <h1 className="mt-3 text-xl font-bold">{a.service_name}</h1>
            <p className="capitalize muted">{fmtLongDate(a.starts_at, t.timezone)} às {fmtTime(a.starts_at, t.timezone)}</p>
            <p className="mt-1 text-sm">com {a.staff_name} · {money(a.price_cents)}</p>
            <p className="mt-3 text-sm">Código: <b className="font-mono">{a.code}</b> · {a.client_name}</p>
            {t.settings.cancellation_policy && <p className="mt-4 text-xs muted">{t.settings.cancellation_policy}</p>}
            {['scheduled', 'confirmed'].includes(a.status) && t.settings.allow_client_cancel && new Date(a.starts_at) > new Date() && (
              <Button variant="danger" className="mt-5 w-full" onClick={() => setConfirm(true)}>Cancelar agendamento</Button>
            )}
            <Link to={`/empresa/${slug}`} className="btn btn-primary mt-3 w-full">Fazer novo agendamento</Link>
          </div>
        )}
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={cancel} loading={busy} danger title="Cancelar agendamento" confirmLabel="Sim, cancelar" text="Seu horário será liberado." />
    </ThemeRoot>
  )
}
