import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3, Bell, Building2, CalendarDays, ClipboardList, CreditCard, LayoutDashboard, Lock, LogOut, Menu, Palette,
  Scissors, Settings, ShieldCheck, UserCircle2, Users, UsersRound, Wallet, X, ExternalLink,
} from 'lucide-react'
import { useLogout, useMe } from '../lib/auth'
import { applyDocumentBrand } from '../lib/theme'
import { ThemeRoot } from '../components/ThemeRoot'
import { Avatar, cx, ErrorState, Loading } from '../components/ui'

type Item = { to: string; label: string; icon: React.ElementType; perm?: string; feature?: string; end?: boolean }
const NAV: { section?: string; items: Item[] }[] = [
  { items: [
    { to: '/app', label: 'Painel', icon: LayoutDashboard, perm: 'dashboard.view', end: true },
    { to: '/app/agenda', label: 'Agenda', icon: CalendarDays },
    { to: '/app/clientes', label: 'Clientes', icon: UsersRound, perm: 'clients.view' },
  ] },
  { section: 'Gestão', items: [
    { to: '/app/servicos', label: 'Serviços', icon: Scissors, perm: 'services.manage' },
    { to: '/app/equipe', label: 'Equipe e horários', icon: Users, perm: 'staff.manage' },
    { to: '/app/financeiro', label: 'Financeiro', icon: Wallet, perm: 'finance.view', feature: 'finance' },
    { to: '/app/relatorios', label: 'Relatórios', icon: BarChart3, perm: 'reports.view', feature: 'reports' },
    { to: '/app/notificacoes', label: 'Notificações', icon: Bell, perm: 'notifications.manage' },
  ] },
  { section: 'Empresa', items: [
    { to: '/app/personalizar', label: 'Personalizar minha empresa', icon: Palette, perm: 'branding.manage' },
    { to: '/app/configuracoes', label: 'Funcionamento', icon: Settings, perm: 'settings.manage' },
    { to: '/app/usuarios', label: 'Usuários e permissões', icon: ShieldCheck, perm: 'users.manage' },
    { to: '/app/assinatura', label: 'Assinatura', icon: CreditCard, perm: 'billing.manage' },
    { to: '/app/atividades', label: 'Registro de atividades', icon: ClipboardList, perm: 'audit.view', feature: 'advanced' },
  ] },
]

const ROLE = { owner: 'Proprietário', admin: 'Administrador', manager: 'Gerente', staff: 'Funcionário' }

export default function AppLayout() {
  const { data: me, isLoading, error, refetch } = useMe()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const logout = useLogout()
  useEffect(() => setOpen(false), [loc.pathname])
  useEffect(() => { if (me) applyDocumentBrand(`${me.tenant.name} — Painel`, me.tenant.branding) }, [me])

  if (isLoading) return <Loading />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />

  const perms = new Set(me.user.permissions)
  const b = me.tenant.branding

  const sidebar = (
    <div className="flex h-full flex-col bg-menu text-menu-ink">
      <div className="flex items-center gap-3 px-5 py-5">
        {b.logo_url
          ? <img src={b.logo_url} alt="" className="h-10 w-10 shrink-0 rounded-brand-sm bg-white/10 object-contain" />
          : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-brand-sm bg-brand text-white"><Building2 className="h-5 w-5" /></div>}
        <div className="min-w-0">
          <p className="truncate font-semibold leading-tight">{me.tenant.name}</p>
          <p className="truncate text-xs opacity-60">{me.plan.name}</p>
        </div>
      </div>
      <nav className="scroll-thin min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {NAV.map((group, gi) => {
          const items = group.items.filter((i) => !i.perm || perms.has(i.perm))
          if (!items.length) return null
          return (
            <div key={gi}>
              {group.section && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider opacity-40">{group.section}</p>}
              {items.map((i) => {
                const locked = i.feature && !me.plan.features[i.feature]
                return (
                  <NavLink key={i.to} to={locked ? '/app/assinatura' : i.to} end={i.end}
                    className={({ isActive }) => cx('group mb-0.5 flex items-center gap-3 rounded-brand-sm px-3 py-2 text-sm transition',
                      isActive && !locked ? 'bg-brand text-white shadow-sm' : 'opacity-80 hover:bg-white/10 hover:opacity-100')}>
                    <i.icon className="h-[18px] w-[18px] shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{i.label}</span>
                    {locked && <Lock className="h-3.5 w-3.5 opacity-60" aria-label="Disponível em planos superiores" />}
                  </NavLink>
                )
              })}
            </div>
          )
        })}
      </nav>
      <div className="border-t border-white/10 p-3">
        <a href={`/empresa/${me.tenant.slug}`} target="_blank" rel="noreferrer"
          className="mb-1 flex items-center gap-3 rounded-brand-sm px-3 py-2 text-sm opacity-80 transition hover:bg-white/10 hover:opacity-100">
          <ExternalLink className="h-[18px] w-[18px]" />Página de agendamento
        </a>
        <Link to="/app/conta" className="flex items-center gap-3 rounded-brand-sm px-3 py-2 transition hover:bg-white/10">
          <Avatar name={me.user.name} size={32} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{me.user.name}</p>
            <p className="truncate text-xs opacity-60">{ROLE[me.user.role]}</p>
          </div>
          <UserCircle2 className="h-4 w-4 opacity-60" />
        </Link>
        <button onClick={logout} className="mt-1 flex w-full items-center gap-3 rounded-brand-sm px-3 py-2 text-sm opacity-80 transition hover:bg-white/10 hover:opacity-100">
          <LogOut className="h-[18px] w-[18px]" />Sair
        </button>
      </div>
    </div>
  )

  const trialDays = me.subscription?.status === 'trialing' && me.subscription.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(me.subscription.trial_ends_at).getTime() - Date.now()) / 864e5)) : null

  return (
    <ThemeRoot branding={b} className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[82%] max-w-xs animate-slide-in shadow-2xl">{sidebar}</aside>
          <button onClick={() => setOpen(false)} aria-label="Fechar menu" className="absolute right-3 top-3 rounded-full bg-white/90 p-2 text-slate-800"><X className="h-5 w-5" /></button>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-ink/10 bg-surface/90 px-4 py-3 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Abrir menu" className="rounded-brand-sm p-2 hover:bg-ink/5"><Menu className="h-5 w-5" /></button>
          {b.logo_url && <img src={b.logo_url} alt="" className="h-7 w-7 rounded object-contain" />}
          <p className="min-w-0 truncate font-semibold">{me.tenant.name}</p>
        </header>
        {trialDays !== null && (
          <div className="border-b border-ink/10 bg-brand/10 px-4 py-2 text-center text-xs sm:text-sm">
            Período de avaliação: {trialDays} {trialDays === 1 ? 'dia restante' : 'dias restantes'}.{' '}
            {perms.has('billing.manage') && <Link to="/app/assinatura" className="font-semibold text-brand underline">Ver planos</Link>}
          </div>
        )}
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8 animate-fade-in" key={loc.pathname}>
          <Outlet />
        </main>
      </div>
    </ThemeRoot>
  )
}
