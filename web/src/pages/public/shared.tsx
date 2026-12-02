import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck2 } from 'lucide-react'
import { ThemeRoot } from '../../components/ThemeRoot'
import { DEFAULT_BRANDING } from '../../lib/theme'

export const PLATFORM = 'AgendaFlex'

export function Logo({ light }: { light?: boolean }) {
  return (
    <Link to="/" className="inline-flex items-center gap-2 font-bold tracking-tight">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white shadow"><CalendarCheck2 className="h-5 w-5" /></span>
      <span className={light ? 'text-white' : ''}>{PLATFORM}</span>
    </Link>
  )
}

export function PlatformShell({ children }: { children: ReactNode }) {
  return <ThemeRoot branding={DEFAULT_BRANDING} className="min-h-dvh">{children}</ThemeRoot>
}

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <PlatformShell>
      <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
        <div className="mb-8"><Logo /></div>
        <div className="card w-full max-w-md p-6 sm:p-8 animate-fade-in">
          <h1 className="text-xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-6 text-center text-sm muted">{footer}</div>}
      </div>
    </PlatformShell>
  )
}
