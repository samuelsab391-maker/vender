import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, Building2, CalendarDays, LayoutDashboard, Moon, RotateCcw, Sun, Users, Wallet } from 'lucide-react'
import { api } from '../../lib/api'
import { useSession } from '../../lib/auth'
import type { Branding } from '../../lib/types'
import { DEFAULT_BRANDING, FONTS, loadFont, readableOn, THEME_PRESETS } from '../../lib/theme'
import { ThemeRoot } from '../../components/ThemeRoot'
import { Button, Card, ColorField, cx, ImageUpload, Input, PageHeader, SaveStatus, Tabs, Textarea, useToast } from '../../components/ui'

const PALETTES = [
  { name: 'Índigo', primary: '#4f46e5', secondary: '#0ea5e9', menu: '#111827' },
  { name: 'Rosa', primary: '#e11d48', secondary: '#f97316', menu: '#1f1020' },
  { name: 'Esmeralda', primary: '#059669', secondary: '#0d9488', menu: '#0b1f1a' },
  { name: 'Âmbar', primary: '#d97706', secondary: '#b45309', menu: '#1c1408' },
  { name: 'Violeta', primary: '#7c3aed', secondary: '#db2777', menu: '#170f2b' },
  { name: 'Grafite', primary: '#334155', secondary: '#64748b', menu: '#0f172a' },
]

export default function BrandingPage() {
  const { me } = useSession()
  const qc = useQueryClient()
  const toast = useToast()
  const [sp] = useSearchParams()
  const [name, setName] = useState(me.tenant.name)
  const [b, setB] = useState<Branding>(me.tenant.branding)
  const [state, setState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [tab, setTab] = useState<'identidade' | 'cores' | 'estilo'>('identidade')
  const [preview, setPreview] = useState<'painel' | 'pagina'>('painel')

  const dirty = useMemo(() => name !== me.tenant.name || JSON.stringify(b) !== JSON.stringify(me.tenant.branding), [b, name, me])
  useEffect(() => { if (dirty) setState('dirty'); else if (state === 'dirty') setState('idle') }, [dirty]) // eslint-disable-line
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])
  useEffect(() => { loadFont(b.font) }, [b.font])
  useEffect(() => { if (tab === 'estilo') FONTS.forEach(loadFont) }, [tab])

  const setColor = (k: keyof Branding['colors'], v: string) => setB((x) => ({ ...x, colors: { ...x.colors, [k]: v } }))
  const set = <K extends keyof Branding>(k: K, v: Branding[K]) => setB((x) => ({ ...x, [k]: v }))

  async function save() {
    setState('saving')
    try {
      const r = await api.put('/app/company/branding', { name, branding: b })
      qc.setQueryData(['me'], (old: any) => old && ({ ...old, tenant: { ...old.tenant, name: r.name, branding: r.branding } }))
      setB(r.branding); setState('saved')
      toast.success('Identidade visual salva e aplicada em todo o sistema.')
    } catch (e) { setState('error'); toast.fromError(e) }
  }

  function applyPalette(p: typeof PALETTES[number]) {
    setB((x) => ({ ...x, colors: { ...x.colors, primary: p.primary, button: p.primary, secondary: p.secondary, menu: p.menu,
      button_text: readableOn(p.primary), menu_text: readableOn(p.menu) } }))
  }
  function setTheme(t: 'light' | 'dark') {
    setB((x) => ({ ...x, theme: t, colors: { ...x.colors, ...THEME_PRESETS[t] } }))
  }

  return (
    <div>
      <PageHeader title="Personalizar minha empresa"
        subtitle={sp.get('bemvindo') ? 'Bem-vindo(a)! Comece deixando o sistema com a cara do seu negócio.' : 'Identidade visual aplicada ao painel e à sua página de agendamento.'}
        actions={<>
          <SaveStatus state={state} />
          <Button variant="secondary" onClick={() => { setB(me.tenant.branding); setName(me.tenant.name) }} disabled={!dirty}>Descartar</Button>
          <Button onClick={save} loading={state === 'saving'} disabled={!dirty}>Salvar alterações</Button>
        </>} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card className="p-5">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'identidade', label: 'Identidade' }, { value: 'cores', label: 'Cores' }, { value: 'estilo', label: 'Estilo' }]} />
          <div className="mt-5 space-y-5">
            {tab === 'identidade' && <>
              <Input label="Nome da empresa" value={name} onChange={(e) => setName(e.target.value)} />
              <Input label="Slogan" value={b.tagline} maxLength={140} onChange={(e) => set('tagline', e.target.value)} placeholder="Ex.: Beleza com hora marcada" />
              <Textarea label="Sobre a empresa (página pública)" value={b.about} maxLength={1000} onChange={(e) => set('about', e.target.value)} />
              <ImageUpload label="Logotipo" value={b.logo_url} onChange={(v) => set('logo_url', v)} hint="PNG com fundo transparente fica melhor." />
              <ImageUpload label="Ícone da plataforma (favicon)" value={b.icon_url} onChange={(v) => set('icon_url', v)} hint="Imagem quadrada, mínimo 64×64 px." />
              <ImageUpload label="Imagem de capa" aspect="wide" value={b.cover_url} onChange={(v) => set('cover_url', v)} hint="Exibida no topo da página de agendamento." />
            </>}
            {tab === 'cores' && <>
              <div>
                <span className="label">Paletas prontas</span>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-3">
                  {PALETTES.map((p) => (
                    <button key={p.name} type="button" onClick={() => applyPalette(p)} className="rounded-brand-sm border border-ink/10 p-2 text-xs transition hover:border-ink/30">
                      <span className="mb-1 flex h-6 overflow-hidden rounded"><span className="flex-1" style={{ background: p.primary }} /><span className="flex-1" style={{ background: p.secondary }} /><span className="flex-1" style={{ background: p.menu }} /></span>
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <ColorField label="Cor principal" value={b.colors.primary} onChange={(v) => setColor('primary', v)} />
                <ColorField label="Cor secundária" value={b.colors.secondary} onChange={(v) => setColor('secondary', v)} />
                <ColorField label="Cor dos botões" value={b.colors.button} onChange={(v) => setColor('button', v)} />
                <ColorField label="Texto dos botões" value={b.colors.button_text} onChange={(v) => setColor('button_text', v)} />
                <ColorField label="Cor do fundo" value={b.colors.background} onChange={(v) => setColor('background', v)} />
                <ColorField label="Cor dos cartões" value={b.colors.surface} onChange={(v) => setColor('surface', v)} />
                <ColorField label="Cor dos textos" value={b.colors.text} onChange={(v) => setColor('text', v)} />
                <ColorField label="Cor do menu" value={b.colors.menu} onChange={(v) => setColor('menu', v)} />
                <ColorField label="Texto do menu" value={b.colors.menu_text} onChange={(v) => setColor('menu_text', v)} />
              </div>
              {readableOn(b.colors.button) !== b.colors.button_text.toLowerCase() && Math.abs(parseInt(b.colors.button.slice(1), 16) - parseInt(b.colors.button_text.slice(1), 16)) < 0x333333 && (
                <p className="rounded-brand-sm bg-amber-500/10 px-3 py-2 text-xs text-amber-700">O texto dos botões pode ter pouco contraste com a cor escolhida.</p>
              )}
            </>}
            {tab === 'estilo' && <>
              <div>
                <span className="label">Tema</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['light', 'dark'] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setTheme(t)}
                      className={cx('flex items-center justify-center gap-2 rounded-brand-sm border px-3 py-2.5 text-sm transition', b.theme === t ? 'border-brand bg-brand/10 text-brand' : 'border-ink/15')}>
                      {t === 'light' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{t === 'light' ? 'Claro' : 'Escuro'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="label">Tipografia</span>
                <div className="grid grid-cols-2 gap-2">
                  {FONTS.map((f) => (
                    <button key={f} type="button" onMouseEnter={() => loadFont(f)} onClick={() => set('font', f)} style={{ fontFamily: `'${f}'` }}
                      className={cx('rounded-brand-sm border px-3 py-2 text-sm transition', b.font === f ? 'border-brand bg-brand/10' : 'border-ink/15 hover:border-ink/30')}>{f}</button>
                  ))}
                </div>
              </div>
              <div>
                <span className="label">Estilo dos botões</span>
                <div className="grid grid-cols-3 gap-2">
                  {([['solid', 'Sólido'], ['outline', 'Contorno'], ['soft', 'Suave']] as const).map(([v, l]) => (
                    <ThemeRoot key={v} root={false} branding={{ ...b, button_style: v }} className="!bg-transparent">
                      <button type="button" onClick={() => set('button_style', v)}
                        className={cx('w-full rounded-brand-sm border p-2 transition', b.button_style === v ? 'border-brand ring-1 ring-brand' : 'border-ink/15')}>
                        <span className="btn btn-primary btn-sm pointer-events-none w-full">{l}</span>
                      </button>
                    </ThemeRoot>
                  ))}
                </div>
              </div>
              <div>
                <span className="label">Arredondamento dos elementos: {b.radius}px</span>
                <input type="range" min={0} max={24} value={b.radius} onChange={(e) => set('radius', Number(e.target.value))} className="w-full accent-[rgb(var(--primary))]" />
                <div className="flex justify-between text-xs muted"><span>Reto</span><span>Arredondado</span></div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setB({ ...DEFAULT_BRANDING, logo_url: b.logo_url, icon_url: b.icon_url, cover_url: b.cover_url, tagline: b.tagline, about: b.about })}>
                <RotateCcw className="h-3.5 w-3.5" />Restaurar visual padrão
              </Button>
            </>}
          </div>
        </Card>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Pré-visualização em tempo real</p>
            <Tabs value={preview} onChange={setPreview} tabs={[{ value: 'painel', label: 'Painel' }, { value: 'pagina', label: 'Página de agendamento' }]} />
          </div>
          <div className="xl:sticky xl:top-6">
            {preview === 'painel' ? <PanelPreview b={b} name={name} /> : <BookingPreview b={b} name={name} />}
          </div>
        </div>
      </div>
    </div>
  )
}

function PanelPreview({ b, name }: { b: Branding; name: string }) {
  const items = [[LayoutDashboard, 'Painel'], [CalendarDays, 'Agenda'], [Users, 'Clientes'], [Wallet, 'Financeiro'], [Bell, 'Notificações']] as const
  return (
    <ThemeRoot root={false} branding={b} className="overflow-hidden rounded-xl border border-black/10 shadow-xl">
      <div className="flex min-h-[420px]">
        <div className="hidden w-44 shrink-0 bg-menu p-3 text-menu-ink sm:block">
          <div className="mb-4 flex items-center gap-2">
            {b.logo_url ? <img src={b.logo_url} className="h-8 w-8 rounded-brand-sm object-contain" alt="" /> : <span className="flex h-8 w-8 items-center justify-center rounded-brand-sm bg-brand text-white"><Building2 className="h-4 w-4" /></span>}
            <span className="truncate text-sm font-semibold">{name}</span>
          </div>
          {items.map(([I, l], i) => (
            <div key={l} className={cx('mb-1 flex items-center gap-2 rounded-brand-sm px-2 py-1.5 text-xs', i === 0 ? 'bg-brand text-white' : 'opacity-75')}><I className="h-3.5 w-3.5" />{l}</div>
          ))}
        </div>
        <div className="min-w-0 flex-1 p-4">
          <p className="text-lg font-bold">Bom dia! 👋</p>
          <p className="text-xs muted">Resumo de hoje</p>
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
            {[['Hoje', '12'], ['Futuros', '48'], ['Faturamento', 'R$ 1.280']].map(([l, v]) => (
              <div key={l} className="card p-3"><p className="text-[10px] uppercase muted">{l}</p><p className="text-lg font-bold">{v}</p></div>
            ))}
          </div>
          <div className="card mt-3 p-3">
            <div className="flex h-24 items-end gap-1.5">
              {[40, 65, 50, 80, 72, 95, 60, 85, 70, 90].map((h, i) => (
                <div key={i} className={cx('flex-1 rounded-t', i % 3 === 2 ? 'bg-brand2' : 'bg-brand')} style={{ height: `${h}%`, opacity: 0.85 }} />
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="btn btn-primary btn-sm">Novo agendamento</span>
            <span className="btn btn-secondary btn-sm">Exportar</span>
            <span className="badge bg-brand/15 text-brand">Confirmado</span>
          </div>
          <div className="mt-3"><span className="input block text-xs muted">Buscar cliente...</span></div>
        </div>
      </div>
    </ThemeRoot>
  )
}

function BookingPreview({ b, name }: { b: Branding; name: string }) {
  return (
    <div className="flex justify-center">
      <ThemeRoot root={false} branding={b} className="w-full max-w-[340px] overflow-hidden rounded-[28px] border-[6px] border-slate-800 shadow-xl">
        <div className="h-24 bg-gradient-to-br from-brand to-brand2" style={b.cover_url ? { backgroundImage: `url(${b.cover_url})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined} />
        <div className="-mt-8 px-4 pb-5">
          {b.logo_url ? <img src={b.logo_url} alt="" className="h-16 w-16 rounded-brand border-4 border-surface bg-surface object-contain" />
            : <span className="flex h-16 w-16 items-center justify-center rounded-brand border-4 border-surface bg-brand text-white"><Building2 /></span>}
          <p className="mt-2 text-lg font-bold">{name}</p>
          {b.tagline && <p className="text-xs muted">{b.tagline}</p>}
          <p className="mt-4 text-sm font-semibold">Escolha um serviço</p>
          {[['Serviço exemplo', '45 min', 'R$ 60,00'], ['Outro serviço', '1h', 'R$ 90,00']].map(([n, d, p], i) => (
            <div key={n} className={cx('card mt-2 flex items-center justify-between p-3', i === 0 && 'ring-2 ring-brand')}>
              <div><p className="text-sm font-medium">{n}</p><p className="text-xs muted">{d}</p></div><p className="text-sm font-semibold text-brand">{p}</p>
            </div>
          ))}
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {['09:00', '09:30', '10:00', '10:30'].map((t, i) => (
              <span key={t} className={cx('rounded-brand-sm border py-1.5 text-center text-xs', i === 1 ? 'border-brand bg-brand text-white' : 'border-ink/15')}>{t}</span>
            ))}
          </div>
          <span className="btn btn-primary mt-4 w-full">Confirmar agendamento</span>
        </div>
      </ThemeRoot>
    </div>
  )
}
