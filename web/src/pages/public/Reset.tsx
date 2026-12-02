import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../../lib/api'
import { Button, Input } from '../../components/ui'
import { AuthCard } from './shared'

export default function Reset({ kind }: { kind: 'user' | 'master' }) {
  const [sp] = useSearchParams()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)
  const login = kind === 'master' ? '/master/login' : '/login'

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setFieldErr({})
    if (password !== confirm) return setFieldErr({ confirm: 'As senhas não conferem' })
    setLoading(true)
    try {
      await api.post(`${kind === 'master' ? '/master' : '/auth'}/reset`, { token: sp.get('token') ?? '', password })
      setDone(true)
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFieldErr(err.fields)
      setError((err as Error).message)
    } finally { setLoading(false) }
  }
  return (
    <AuthCard title="Definir nova senha">
      {done ? (
        <div className="space-y-4">
          <p className="rounded-brand-sm bg-emerald-500/10 px-3 py-3 text-sm text-emerald-700">Senha alterada com sucesso.</p>
          <Link to={login} className="btn btn-primary w-full">Ir para o login</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Input label="Nova senha" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
            hint="Mínimo de 8 caracteres, com letras e números." error={fieldErr.password} />
          <Input label="Confirmar senha" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fieldErr.confirm} />
          {error && !fieldErr.password && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" loading={loading}>Salvar nova senha</Button>
        </form>
      )}
    </AuthCard>
  )
}
