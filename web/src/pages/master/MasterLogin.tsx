import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ShieldAlert } from 'lucide-react'
import { api } from '../../lib/api'
import { Button, Input } from '../../components/ui'

export default function MasterLogin() {
  const [f, setF] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const qc = useQueryClient()
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    try { await api.post('/master/login', f); await qc.invalidateQueries({ queryKey: ['master-me'] }); nav('/master') } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#0b1416] px-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-7" style={{ ['--primary' as any]: '15 118 110', ['--button' as any]: '15 118 110' }}>
        <div className="flex items-center gap-2"><ShieldAlert className="h-6 w-6 text-teal-700" /><h1 className="text-lg font-bold">Painel Master</h1></div>
        <p className="text-sm muted">Acesso restrito ao proprietário da plataforma. Administradores de empresas entram em <Link to="/login" className="text-brand underline">/login</Link>.</p>
        <Input label="E-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="username" />
        <Input label="Senha" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button type="submit" className="w-full" loading={busy}>Entrar</Button>
        <p className="text-center text-xs"><Link to="/master/recuperar-senha" className="muted">Esqueci minha senha</Link></p>
      </form>
    </div>
  )
}
