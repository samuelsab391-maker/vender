import { useState } from 'react'
import { api, ApiError } from '../../lib/api'
import { useLogout, useSession } from '../../lib/auth'
import { Button, Card, Input, PageHeader, useToast } from '../../components/ui'

export default function Account() {
  const { me } = useSession()
  const toast = useToast()
  const logout = useLogout()
  const [f, setF] = useState({ current: '', next: '', confirm: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErrs({})
    if (f.next !== f.confirm) return setErrs({ confirm: 'As senhas não conferem' })
    setBusy(true)
    try { await api.post('/auth/change-password', { current: f.current, next: f.next }); toast.success('Senha alterada. Outras sessões foram encerradas.'); setF({ current: '', next: '', confirm: '' }) }
    catch (err) { const e2 = err as ApiError; setErrs(e2.fields ?? (e2.message.includes('atual') ? { current: e2.message } : {})); toast.fromError(err) } finally { setBusy(false) }
  }
  return (
    <div className="max-w-xl">
      <PageHeader title="Minha conta" />
      <Card className="mb-4 p-5 text-sm">
        <p><b>{me.user.name}</b></p><p className="muted">{me.user.email}</p>
        <p className="mt-2 muted">Empresa: {me.tenant.name} · Página: /empresa/{me.tenant.slug}</p>
      </Card>
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Alterar senha</h2>
        <form onSubmit={save} className="space-y-4">
          <Input label="Senha atual" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} error={errs.current} />
          <Input label="Nova senha" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} error={errs.next} hint="Mínimo 8 caracteres com letras e números." />
          <Input label="Confirmar nova senha" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} error={errs.confirm} />
          <div className="flex justify-between"><Button type="button" variant="ghost" onClick={logout}>Sair</Button><Button type="submit" loading={busy}>Salvar</Button></div>
        </form>
      </Card>
    </div>
  )
}
