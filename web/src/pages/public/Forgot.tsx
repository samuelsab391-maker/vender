import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { Button, Input } from '../../components/ui'
import { AuthCard } from './shared'

export default function Forgot({ kind }: { kind: 'user' | 'master' }) {
  const [email, setEmail] = useState('')
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const base = kind === 'master' ? '/master' : '/auth'
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setLoading(true)
    try { const r = await api.post(`${base}/forgot`, { email }); setDone(r.message) } catch (err) { setError((err as Error).message) } finally { setLoading(false) }
  }
  return (
    <AuthCard title="Recuperar senha" subtitle="Enviaremos um link de redefinição para o seu e-mail."
      footer={<Link to={kind === 'master' ? '/master/login' : '/login'} className="text-brand">Voltar ao login</Link>}>
      {done ? <p className="rounded-brand-sm bg-emerald-500/10 px-3 py-3 text-sm text-emerald-700">{done}</p> : (
        <form onSubmit={submit} className="space-y-4">
          <Input label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" loading={loading}>Enviar link</Button>
        </form>
      )}
    </AuthCard>
  )
}
