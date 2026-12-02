import { Plus, Trash2 } from 'lucide-react'
import type { Interval } from '../lib/types'
import { WEEKDAYS } from '../lib/format'
import { IconButton, Toggle } from './ui'

/** Editor semanal: cada dia com zero ou mais intervalos (os vãos entre eles são as pausas). */
export function HoursEditor({ value, onChange }: { value: Record<string, Interval[]>; onChange: (v: Record<string, Interval[]>) => void }) {
  const setDay = (d: number, list: Interval[]) => onChange({ ...value, [d]: list })
  return (
    <div className="divide-y divide-ink/5 rounded-brand-sm border border-ink/10">
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const list = value[d] ?? []
        const open = list.length > 0
        return (
          <div key={d} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start">
            <div className="flex w-40 shrink-0 items-center gap-3 sm:pt-1.5">
              <Toggle checked={open} onChange={(v) => setDay(d, v ? [{ start: '09:00', end: '18:00' }] : [])} />
              <span className="text-sm font-medium">{WEEKDAYS[d]}</span>
            </div>
            {open ? (
              <div className="flex flex-1 flex-col gap-2">
                {list.map((iv, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <input type="time" className="input w-[120px]" value={iv.start} aria-label="Início"
                      onChange={(e) => setDay(d, list.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                    <span className="text-sm muted">até</span>
                    <input type="time" className="input w-[120px]" value={iv.end} aria-label="Fim"
                      onChange={(e) => setDay(d, list.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
                    <IconButton label="Remover intervalo" onClick={() => setDay(d, list.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></IconButton>
                    {iv.end <= iv.start && <span className="text-xs text-red-500">Fim deve ser após o início</span>}
                  </div>
                ))}
                {list.length < 6 && (
                  <button type="button" className="inline-flex w-fit items-center gap-1 text-xs font-medium text-brand"
                    onClick={() => { const last = list[list.length - 1]; setDay(d, [...list, { start: last?.end ?? '13:00', end: '18:00' }]) }}>
                    <Plus className="h-3.5 w-3.5" />Adicionar intervalo (pausa entre eles)
                  </button>
                )}
              </div>
            ) : <span className="text-sm muted sm:pt-1.5">Fechado</span>}
          </div>
        )
      })}
    </div>
  )
}
