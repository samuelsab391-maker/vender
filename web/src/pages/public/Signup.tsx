import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, XCircle } from 'lucide-react'
import { api, ApiError, qs } from '../../lib/api'
import { typingPhone } from '../../lib/format'
import { Button, cx, Input } from '../../components/ui'
import { AuthCard } from './shared'
import { usePlatform } from '../../lib/platform'
import { ShoppingCart } from 'lucide-react'

const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50)

export default function Signup() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const platform = usePlatform().data
  const [f, setF] = useState({ companyName: '', slug: '', ownerName: '', email: '', phone: '', password: '', acceptTerms: false })
  const [slugTouched, setSlugTouched] = useState(false)
  const [slugState, setSlugState] = useState<{ available: boolean; reason: string | null } | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }))

  useEffect(() => { if (!slugTouched) set('slug', slugify(f.companyName)) }, [f.companyName, slugTouched])
  useEffect(() => {
    if (f.slug.length < 3) { setSlugState(null); return }
    const t = setTimeout(() => api.get(`/auth/slug-available${qs({ slug: f.slug })}`).then(setSlugState).catch(() => {}), 350)
    return () => clearTimeout(t)
  }, [f.slug])

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setErrors({})
    setLoading(true)
    try {
      await api.post('/auth/signup', { ...f, phone: f.phone || undefined })
      await qc.invalidateQueries({ queryKey: ['me'] })
      nav('/app/personalizar?bemvindo=1', { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {})
        setError(err.message)
      }
    } finally { setLoading(false) }
  }

  return (
    <AuthCard title="Cadastre sua empresa" subtitle="Crie seu ambiente exclusivo em menos de um minuto."
      footer={<>Já tem conta? <Link to="/login" className="font-semibold text-brand">Entrar</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {platform?.purchaseRequired && (
          <div className="rounded-brand-sm border border-brand/30 bg-brand/5 p-3 text-sm">
            <p>Use <b>o mesmo e-mail informado na compra</b>. Cada compra libera o cadastro de uma empresa.</p>
            {platform.checkoutUrl && (
              <a href={platform.checkoutUrl} className="mt-2 inline-flex items-center gap-1 font-semibold text-brand"><ShoppingCart className="h-4 w-4" />Ainda não comprou? Adquira aqui</a>
            )}
          </div>
        )}
        <Input label="Nome da empresa" value={f.companyName} onChange={(e) => set('companyName', e.target.value)} error={errors.companyName} required />
        <div>
          <Input label="Endereço da sua página de agendamento" value={f.slug} error={errors.slug}
            onChange={(e) => { setSlugTouched(true); set('slug', slugify(e.target.value)) }} />
          <p className={cx('mt-1 flex items-center gap-1 text-xs', slugState?.available ? 'text-emerald-600' : slugState ? 'text-red-500' : 'muted')}>
            {slugState?.available ? <CheckCircle2 className="h-3.5 w-3.5" /> : slugState ? <XCircle className="h-3.5 w-3.5" /> : null}
            {window.location.host}/empresa/<b>{f.slug || 'sua-empresa'}</b>{slugState && !slugState.available ? ` — ${slugState.reason}` : ''}
          </p>
        </div>
        <Input label="Seu nome" value={f.ownerName} onChange={(e) => set('ownerName', e.target.value)} error={errors.ownerName} autoComplete="name" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="E-mail" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} error={errors.email} autoComplete="email" />
          <Input label="WhatsApp (opcional)" inputMode="tel" value={f.phone} onChange={(e) => set('phone', typingPhone(e.target.value))} error={errors.phone} />
        </div>
        <Input label="Senha" type="password" value={f.password} onChange={(e) => set('password', e.target.value)} error={errors.password}
          hint="Mínimo de 8 caracteres, com letras e números." autoComplete="new-password" />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 accent-[rgb(var(--primary))]" checked={f.acceptTerms} onChange={(e) => set('acceptTerms', e.target.checked)} />
          <span>Li e aceito os termos de uso e a política de privacidade.</span>
        </label>
        {errors.acceptTerms && <p className="text-xs text-red-500">{errors.acceptTerms}</p>}
        {error && <p className="rounded-brand-sm bg-red-500/10 px-3 py-2 text-sm text-red-600" role="alert">{error}</p>}
        <Button type="submit" className="w-full" loading={loading}>Criar minha empresa</Button>
      </form>
    </AuthCard>
  )
}
