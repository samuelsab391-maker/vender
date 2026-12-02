import { useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, ClipboardList, CreditCard, Layers, LayoutDashboard, LogOut, Menu, ShieldAlert, X } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { ThemeRoot } from '../../components/ThemeRoot'
import { cx, ErrorState, Loading } from '../../components/ui'
import { DEFAULT_BRANDING } from '../../lib/theme'

// Visual próprio (neutro/escuro) para nunca ser confundido com o painel de uma empresa.
const MASTER_BRANDING = { ...DEFAULT_BRANDING, colors: { ...DEFAULT_BRANDING.colors, primary: '#0f766e', button: '#0f766e', menu: '#0b1416', menu_text: '#d1fae5' }, radius: 8 }

export function useMaster() {
  return useQuery<any>({
    queryKey: ['master-me'],
    queryFn: async () => { try { return await api.get('/master/me') } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e } },
    retry: false,
  })
}

const NAV = [
  { to: '/master', label: 'Visão geral', icon: LayoutDashboard, end: true },
  { to: '/master/empresas', label: 'Empresas', icon: Building2 },
  { to: '/master/planos', label: 'Planos e limites', icon: Layers },
  { to: '/master/cobranca', label: 'Assinaturas e pagamentos', icon: CreditCard },
  { to: '/master/atividades', label: 'Auditoria', icon: ClipboardList },
]

export default function MasterLayout() {
  const q = useMaster()
  const qc = useQueryClient()
  const loc = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false); document.title = 'Painel master — AgendaFlex' }, [loc.pathname])
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data) return <Navigate to="/master/login" replace />
  async function logout() { await api.post('/master/logout'); qc.clear(); window.location.href = '/master/login' }
  const side = (
    <div className="flex h-full flex-col bg-menu text-menu-ink">
      <div className="flex items-center gap-2 px-5 py-5"><ShieldAlert className="h-6 w-6 text-emerald-400" /><div><p className="font-bold leading-tight">Painel Master</p><p className="text-xs opacity-60">Proprietário da plataforma</p></div></div>
      <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3">
        {NAV.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => cx('flex items-center gap-3 rounded-brand-sm px-3 py-2 text-sm transition', isActive ? 'bg-brand text-white' : 'opacity-80 hover:bg-white/10')}>
            <i.icon className="h-[18px] w-[18px]" />{i.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 p-3 text-sm">
        <p className="truncate px-3 font-medium">{q.data.admin.name}</p><p className="truncate px-3 text-xs opacity-60">{q.data.admin.email}</p>
        <button onClick={logout} className="mt-2 flex w-full items-center gap-3 rounded-brand-sm px-3 py-2 opacity-80 hover:bg-white/10"><LogOut className="h-4 w-4" />Sair</button>
      </div>
    </div>
  )
  return (
    <ThemeRoot branding={MASTER_BRANDING} className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 hidden w-60 lg:block">{side}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} /><aside className="absolute inset-y-0 left-0 w-72 animate-slide-in">{side}</aside>
        <button onClick={() => setOpen(false)} className="absolute right-3 top-3 rounded-full bg-white p-2 text-slate-800" aria-label="Fechar"><X className="h-5 w-5" /></button></div>}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-ink/10 bg-surface px-4 py-3 lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Menu"><Menu className="h-5 w-5" /></button><p className="font-semibold">Painel Master</p>
        </header>
        {(!q.data.integrations.email || !q.data.integrations.gateway) && (
          <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-xs text-amber-800">
            Integrações pendentes: {!q.data.integrations.email && 'SMTP (e-mails de recuperação de senha) '}{!q.data.integrations.gateway && '· Gateway de pagamento (cobrança recorrente — assinaturas geridas manualmente)'}. Configure no arquivo .env do servidor.
          </div>
        )}
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8"><Outlet /></main>
      </div>
    </ThemeRoot>
  )
}
