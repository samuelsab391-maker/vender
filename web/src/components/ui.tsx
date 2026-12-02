import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, ImagePlus, Info, Loader2, Trash2, X, XCircle } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { centsToInput, parseMoney } from '../lib/format'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

// Botões ---------------------------------------------------------------------------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
export function Button({ variant = 'primary', size, loading, className, children, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm'; loading?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || loading} className={cx('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', className)}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

export function IconButton({ label, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...p} aria-label={label} title={label}
      className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-brand-sm text-ink/70 transition hover:bg-ink/5 hover:text-ink', className)}>
      {children}
    </button>
  )
}

// Campos ---------------------------------------------------------------------------------
export function Field({ label, error, hint, children, className, htmlFor }: { label?: string; error?: string; hint?: string; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cx('min-w-0', className)}>
      {label && <label className="label" htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <p className="mt-1 text-xs text-red-500">{error}</p> : hint ? <p className="mt-1 text-xs muted">{hint}</p> : null}
    </div>
  )
}

export function Input({ label, error, hint, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; hint?: string }) {
  const autoId = useId()
  const id = p.id ?? autoId
  return (
    <Field label={label} error={error} hint={hint} className={className} htmlFor={id}>
      <input {...p} id={id} className={cx('input', error && 'input-error')} aria-invalid={!!error} />
    </Field>
  )
}

export function Select({ label, error, className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string }) {
  const autoId = useId()
  const id = p.id ?? autoId
  return (
    <Field label={label} error={error} className={className} htmlFor={id}>
      <select {...p} id={id} className={cx('input pr-8', error && 'input-error')}>{children}</select>
    </Field>
  )
}

export function Textarea({ label, error, className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; error?: string }) {
  const autoId = useId()
  const id = p.id ?? autoId
  return (
    <Field label={label} error={error} className={className} htmlFor={id}>
      <textarea rows={3} {...p} id={id} className={cx('input resize-y', error && 'input-error')} />
    </Field>
  )
}

export function MoneyInput({ label, value, onChange, error, className }: { label?: string; value: number; onChange: (c: number) => void; error?: string; className?: string }) {
  const [text, setText] = useState(centsToInput(value))
  const last = useRef(value)
  const id = useId()
  useEffect(() => { if (value !== last.current) { setText(centsToInput(value)); last.current = value } }, [value])
  return (
    <Field label={label} error={error} className={className} htmlFor={id}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm muted">R$</span>
        <input id={id} inputMode="decimal" className={cx('input pl-9', error && 'input-error')} value={text}
          onChange={(e) => { setText(e.target.value); const c = parseMoney(e.target.value); last.current = c; onChange(c) }}
          onBlur={() => setText(centsToInput(value))} />
      </div>
    </Field>
  )
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex cursor-pointer items-start gap-3', disabled && 'cursor-not-allowed opacity-60')}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-brand' : 'bg-ink/20')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
      {(label || description) && (
        <span className="min-w-0">
          {label && <span className="block text-sm font-medium">{label}</span>}
          {description && <span className="block text-xs muted">{description}</span>}
        </span>
      )}
    </label>
  )
}

/** Seletor visual + campo HEX manual */
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const valid = /^#[0-9a-fA-F]{6}$/.test(text)
  const id = useId()
  return (
    <Field label={label} error={!valid ? 'Formato #RRGGBB' : undefined} htmlFor={id}>
      <div className="flex items-center gap-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} (seletor)`}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-brand-sm border border-ink/15 bg-surface p-1" />
        <input id={id} className={cx('input font-mono uppercase', !valid && 'input-error')} value={text} maxLength={7}
          onChange={(e) => {
            let v = e.target.value.trim()
            if (v && !v.startsWith('#')) v = '#' + v
            setText(v)
            if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v.toLowerCase())
          }} />
      </div>
    </Field>
  )
}

export function ImageUpload({ label, value, onChange, aspect = 'square', hint }: { label: string; value: string | null; onChange: (url: string | null) => void; aspect?: 'square' | 'wide'; hint?: string }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  async function pick(f: File | undefined) {
    if (!f) return
    if (f.size > 3 * 1024 * 1024) return toast.error('A imagem deve ter no máximo 3 MB.')
    setBusy(true)
    try { const { url } = await api.upload(f); onChange(url) } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => ref.current?.click()}
          className={cx('relative flex shrink-0 items-center justify-center overflow-hidden rounded-brand-sm border-2 border-dashed border-ink/15 bg-ink/[.03] text-ink/40 transition hover:border-brand hover:text-brand',
            aspect === 'wide' ? 'h-20 w-36' : 'h-20 w-20')}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6" />}
        </button>
        <div className="flex flex-col gap-1">
          <Button type="button" variant="secondary" size="sm" onClick={() => ref.current?.click()} loading={busy}>{value ? 'Trocar' : 'Enviar imagem'}</Button>
          {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}><Trash2 className="h-3.5 w-3.5" />Remover</Button>}
        </div>
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      </div>
    </Field>
  )
}

// Estrutura --------------------------------------------------------------------------------
export function Card({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cx('card', className)}>{children}</div>
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-brand', className)} />
}

export function Loading({ label = 'Carregando...' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm muted"><Spinner />{label}</div>
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      <XCircle className="h-8 w-8 text-red-500" />
      <p className="text-sm">{(error as Error)?.message || 'Não foi possível carregar.'}</p>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Tentar novamente</Button>}
    </div>
  )
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      {icon && <div className="mb-1 rounded-full bg-brand/10 p-3 text-brand">{icon}</div>}
      <p className="font-semibold">{title}</p>
      {text && <p className="max-w-sm text-sm muted">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Badge({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx('badge', className)}>{children}</span>
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode }[] }) {
  return (
    <div className="scroll-thin -mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {tabs.map((t) => (
        <button key={t.value} type="button" onClick={() => onChange(t.value)}
          className={cx('whitespace-nowrap rounded-brand-sm px-3 py-1.5 text-sm font-medium transition',
            value === t.value ? 'bg-brand text-white shadow-sm' : 'text-ink/70 hover:bg-ink/5')}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

// Modal -----------------------------------------------------------------------------------
export function Modal({ open, onClose, title, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  // Renderiza dentro do contêiner temático da empresa para herdar cores, fonte e estilo dos botões.
  const host = document.querySelector('[data-theme-root]') ?? document.body
  const widths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true"
        className={cx('relative flex max-h-[92dvh] w-full flex-col rounded-t-brand bg-surface text-ink shadow-2xl animate-fade-in sm:rounded-brand', widths[size])}>
        <div className="flex items-center justify-between gap-3 border-b border-ink/10 px-5 py-4">
          <h2 className="min-w-0 truncate text-lg font-semibold">{title}</h2>
          <IconButton label="Fechar" onClick={onClose}><X className="h-5 w-5" /></IconButton>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-ink/10 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    host,
  )
}

export function ConfirmDialog({ open, onClose, onConfirm, title, text, confirmLabel = 'Confirmar', danger, loading, children }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; text?: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean; children?: ReactNode
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<>
      <Button variant="secondary" onClick={onClose}>Voltar</Button>
      <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
    </>}>
      <div className="flex gap-3">
        {danger && <AlertTriangle className="h-6 w-6 shrink-0 text-red-500" />}
        <div className="min-w-0 flex-1 space-y-3 text-sm">{text && <div>{text}</div>}{children}</div>
      </div>
    </Modal>
  )
}

// Toasts ----------------------------------------------------------------------------------
type Toast = { id: number; type: 'success' | 'error' | 'info'; text: string }
const ToastCtx = createContext<{ success: (t: string) => void; error: (t: string) => void; info: (t: string) => void; fromError: (e: unknown) => void }>(null!)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((type: Toast['type'], text: string) => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x.slice(-3), { id, type, text }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), type === 'error' ? 6000 : 3500)
  }, [])
  const value = {
    success: (t: string) => push('success', t), error: (t: string) => push('error', t), info: (t: string) => push('info', t),
    fromError: (e: unknown) => push('error', e instanceof ApiError || e instanceof Error ? e.message : 'Erro inesperado.'),
  }
  const icons = { success: <CheckCircle2 className="h-5 w-5 text-emerald-500" />, error: <XCircle className="h-5 w-5 text-red-500" />, info: <Info className="h-5 w-5 text-sky-500" /> }
  return (
    <ToastCtx.Provider value={value}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-auto sm:left-auto sm:right-4 sm:top-4 sm:items-end" aria-live="polite">
          {items.map((t) => (
            <div key={t.id} className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-black/5 bg-white px-4 py-3 text-sm text-slate-800 shadow-lg animate-fade-in">
              {icons[t.type]}<span className="min-w-0 flex-1">{t.text}</span>
            </div>
          ))}
        </div>, document.body)}
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/** Indicador de salvamento (salvo / salvando / alterações não salvas) */
export function SaveStatus({ state }: { state: 'idle' | 'dirty' | 'saving' | 'saved' | 'error' }) {
  const map = {
    idle: null,
    dirty: <span className="text-amber-600">● Alterações não salvas</span>,
    saving: <span className="inline-flex items-center gap-1 muted"><Loader2 className="h-3 w-3 animate-spin" />Salvando...</span>,
    saved: <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />Salvo</span>,
    error: <span className="text-red-500">Falha ao salvar</span>,
  }
  return <span className="text-xs">{map[state]}</span>
}

export function StatCard({ label, value, icon, hint, tone = 'brand' }: { label: string; value: ReactNode; icon: ReactNode; hint?: ReactNode; tone?: 'brand' | 'green' | 'red' | 'amber' | 'sky' }) {
  const tones = { brand: 'bg-brand/10 text-brand', green: 'bg-emerald-500/10 text-emerald-600', red: 'bg-red-500/10 text-red-600', amber: 'bg-amber-500/10 text-amber-600', sky: 'bg-sky-500/10 text-sky-600' }
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium uppercase tracking-wide muted">{label}</p>
          <p className="mt-1 truncate text-2xl font-bold">{value}</p>
          {hint && <p className="mt-1 truncate text-xs muted">{hint}</p>}
        </div>
        <div className={cx('shrink-0 rounded-brand-sm p-2.5', tones[tone])}>{icon}</div>
      </div>
    </Card>
  )
}

export function Avatar({ name, src, color, size = 36 }: { name: string; src?: string | null; color?: string; size?: number }) {
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase()
  return src
    ? <img src={src} alt={name} style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
    : <span style={{ width: size, height: size, background: color ?? 'rgb(var(--primary))', fontSize: size * 0.38 }}
        className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white">{initials}</span>
}
