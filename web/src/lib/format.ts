const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const money = (cents: number | null | undefined) => brl.format((cents ?? 0) / 100)

/** "12,50" | "12.50" | "1.234,56" -> centavos */
export function parseMoney(input: string): number {
  const clean = input.replace(/[^\d,.-]/g, '')
  if (!clean) return 0
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean
  const n = Number(normalized)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}
export const centsToInput = (c: number) => (c / 100).toFixed(2).replace('.', ',')

/** Formata data/hora no fuso da empresa */
export function fmtDate(iso: string | Date, tz: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'short' }) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, ...opts }).format(new Date(iso))
}
export const fmtTime = (iso: string | Date, tz: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
export const fmtDateTime = (iso: string | Date, tz: string) =>
  `${fmtDate(iso, tz)} ${fmtTime(iso, tz)}`
export const fmtLongDate = (iso: string | Date, tz: string) =>
  fmtDate(iso, tz, { weekday: 'long', day: '2-digit', month: 'long' })

/** Partes de data (YYYY-MM-DD) e minutos do dia no fuso indicado */
export function zonedParts(d: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

/** Converte data local (YYYY-MM-DD) + HH:MM no fuso da empresa para ISO UTC */
export function zonedToUtc(date: string, time: string, tz: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  // ajusta pelo deslocamento do fuso naquele instante (duas iterações cobrem horário de verão)
  let ts = guess
  for (let i = 0; i < 2; i++) {
    const parts = zonedParts(new Date(ts), tz)
    const [py, pm, pd] = parts.date.split('-').map(Number)
    const asUtc = Date.UTC(py, pm - 1, pd, Math.floor(parts.minutes / 60), parts.minutes % 60)
    ts += guess - asUtc
  }
  return new Date(ts).toISOString()
}

export function todayIn(tz: string) { return zonedParts(new Date(), tz).date }

export function addDays(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}
export function weekdayOf(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
export function startOfWeek(date: string) { return addDays(date, -weekdayOf(date)) }
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
export const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
export const dateLabel = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return `${WEEKDAYS[weekdayOf(date)]}, ${d} de ${MONTHS[m - 1].toLowerCase()} de ${y}`
}
export const shortDate = (date: string) => { const [, m, d] = date.split('-'); return `${d}/${m}` }

export function phoneMask(digits: string | null | undefined) {
  if (!digits) return ''
  let d = digits.replace(/\D/g, '')
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2)
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return digits
}
export function typingPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11)
  if (d.length <= 2) return d.length ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

export const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`)

export const STATUS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: 'Pendente', cls: 'bg-amber-500/15 text-amber-600' },
  confirmed: { label: 'Confirmado', cls: 'bg-sky-500/15 text-sky-600' },
  completed: { label: 'Concluído', cls: 'bg-emerald-500/15 text-emerald-600' },
  canceled: { label: 'Cancelado', cls: 'bg-red-500/15 text-red-600' },
  no_show: { label: 'Falta', cls: 'bg-zinc-500/20 text-zinc-500' },
}
