// Gráficos com a cor da marca da empresa: série única = cor principal; marcas finas, grade discreta, tooltip.
import type { ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useMe } from '../lib/auth'

/** Cores lidas do contêiner temático atual (empresa ou painel master). */
export function useChartColors() {
  useMe() // re-renderiza quando a identidade visual muda
  const el = document.querySelector('[data-theme-root]') as HTMLElement | null
  const read = (v: string, fb: string) => {
    const raw = el?.style.getPropertyValue(v).trim()
    return raw ? `rgb(${raw.split(' ').join(',')})` : fb
  }
  return { primary: read('--primary', '#4f46e5'), text: read('--text', '#0f172a'), surface: read('--surface', '#ffffff') }
}

const axis = (text: string) => ({ stroke: 'transparent', tick: { fill: text, fillOpacity: 0.55, fontSize: 11 }, tickLine: false })

function Tip({ active, payload, label, fmt, labelFmt }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-brand-sm border border-ink/10 bg-surface px-3 py-2 text-xs text-ink shadow-lg">
      <p className="mb-1 font-medium">{labelFmt ? labelFmt(label) : label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="muted">{p.name}:</span><b>{fmt ? fmt(p.value) : p.value}</b>
        </p>
      ))}
    </div>
  )
}

export function ChartCard({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-2">
        <div className="min-w-0"><h3 className="font-semibold">{title}</h3>{subtitle && <p className="text-xs muted">{subtitle}</p>}</div>
        {action}
      </div>
      {children}
    </div>
  )
}

export function TrendChart({ data, x, y, name, fmt, xFmt, height = 240 }: {
  data: any[]; x: string; y: string; name: string; fmt?: (v: number) => string; xFmt?: (v: string) => string; height?: number
}) {
  const { primary, text } = useChartColors()
  const id = `g-${y}`
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primary} stopOpacity={0.25} /><stop offset="100%" stopColor={primary} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={text} strokeOpacity={0.08} />
        <XAxis dataKey={x} {...axis(text)} tickFormatter={xFmt} minTickGap={24} />
        <YAxis {...axis(text)} tickFormatter={fmt} width={fmt ? 70 : 40} allowDecimals={false} domain={[0, (max: number) => Math.max(max, fmt ? 10000 : 4)]} />
        <Tooltip content={<Tip fmt={fmt} labelFmt={xFmt} />} cursor={{ stroke: text, strokeOpacity: 0.2 }} />
        <Area type="monotone" dataKey={y} name={name} stroke={primary} strokeWidth={2} fill={`url(#${id})`} activeDot={{ r: 4, strokeWidth: 2 }} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function BarsChart({ data, x, y, name, fmt, xFmt, height = 240, horizontal }: {
  data: any[]; x: string; y: string; name: string; fmt?: (v: number) => string; xFmt?: (v: any) => string; height?: number; horizontal?: boolean
}) {
  const { primary, text } = useChartColors()
  if (horizontal) {
    return (
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 36)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barCategoryGap={8}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey={x} {...axis(text)} width={120} tickFormatter={(v: string) => v.length > 16 ? v.slice(0, 15) + '…' : v} />
          <Tooltip content={<Tip fmt={fmt} />} cursor={{ fill: text, fillOpacity: 0.04 }} />
          <Bar dataKey={y} name={name} fill={primary} radius={[0, 4, 4, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    )
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={text} strokeOpacity={0.08} />
        <XAxis dataKey={x} {...axis(text)} tickFormatter={xFmt} />
        <YAxis {...axis(text)} tickFormatter={fmt} allowDecimals={false} width={fmt ? 70 : 40} domain={[0, (max: number) => Math.max(max, fmt ? 10000 : 4)]} />
        <Tooltip content={<Tip fmt={fmt} labelFmt={xFmt} />} cursor={{ fill: text, fillOpacity: 0.04 }} />
        <Bar dataKey={y} name={name} fill={primary} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  )
}
