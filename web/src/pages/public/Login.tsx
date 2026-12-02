import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { Button, Input } from '../../components/ui'
import { AuthCard } from './shared'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const nav = useNavigate()
  const qc = useQueryClient()
  const [sp] = useSearchParams()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setLoading(true)
    try {
      await api.post('/auth/login', { email, password })
      await qc.invalidateQueries({ queryKey: ['me'] })
      const next = sp.get('next')
      nav(next && next.startsWith('/app') ? next : '/app', { replace: true })
    } catch (err) { setError((err as Error).message) } finally { setLoading(false) }
  }

  return (
    <AuthCard title="Entrar no painel" subtitle="Acesse a área administrativa da sua empresa."
      footer={<>Ainda não tem conta? <Link to="/cadastro" className="font-semibold text-brand">Cadastre sua empresa</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Input label="Senha" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="rounded-brand-sm bg-red-500/10 px-3 py-2 text-sm text-red-600" role="alert">{error}</p>}
        <Button type="submit" className="w-full" loading={loading}>Entrar</Button>
        <p className="text-center text-sm"><Link to="/recuperar-senha" className="text-brand">Esqueci minha senha</Link></p>
      </form>
    </AuthCard>
  )
}
