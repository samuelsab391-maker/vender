import { Link } from 'react-router-dom'
import { BarChart3, Bell, CalendarDays, Check, Palette, ShieldCheck, Smartphone, Users, Wallet } from 'lucide-react'
import { Logo, PLATFORM, PlatformShell } from './shared'

const FEATURES = [
  { icon: Palette, title: 'Sua marca em tudo', text: 'Logotipo, cores, tipografia, botões e tema aplicados no painel e na página de agendamento.' },
  { icon: CalendarDays, title: 'Agenda inteligente', text: 'Disponibilidade calculada automaticamente, sem conflitos de horário, com pausas e bloqueios.' },
  { icon: Smartphone, title: 'Agendamento online 24h', text: 'Seus clientes agendam pelo celular em poucos toques, sem precisar criar conta.' },
  { icon: Users, title: 'Equipe e permissões', text: 'Horários individuais, serviços por profissional e níveis de acesso personalizáveis.' },
  { icon: Wallet, title: 'Financeiro integrado', text: 'Pagamentos ligados aos atendimentos, despesas, valores pendentes e relatórios.' },
  { icon: Bell, title: 'WhatsApp oficial', text: 'Confirmações, lembretes e avisos pela API oficial do WhatsApp Business (Meta).' },
  { icon: BarChart3, title: 'Indicadores', text: 'Faturamento, cancelamentos, horários mais movimentados e desempenho da equipe.' },
  { icon: ShieldCheck, title: 'Segurança de verdade', text: 'Dados isolados por empresa no banco de dados, sessões seguras e registro de atividades.' },
]


export default function Landing() {
  return (
    <PlatformShell>
      <header className="sticky top-0 z-20 border-b border-ink/5 bg-surface/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Logo />
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link to="/login" className="btn btn-ghost">Entrar</Link>
            <Link to="/cadastro" className="btn btn-primary">Criar conta</Link>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(60%_60%_at_70%_0%,rgb(var(--primary)/.18),transparent),radial-gradient(40%_50%_at_0%_100%,rgb(var(--secondary)/.15),transparent)]" />
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 sm:py-24 lg:grid-cols-2">
          <div>
            <span className="badge bg-brand/10 text-brand">Plataforma de agendamento white-label</span>
            <h1 className="mt-4 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              Um sistema de agendamento com a <span className="text-brand">cara do seu negócio</span>.
            </h1>
            <p className="mt-5 max-w-xl text-lg muted">
              Agenda, clientes, equipe, financeiro e página de agendamento online — tudo personalizado com sua marca, suas cores e seus serviços.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/cadastro" className="btn btn-primary px-6 py-3 text-base">Criar conta grátis</Link>
              <a href="#recursos" className="btn btn-secondary px-6 py-3 text-base">Ver recursos</a>
            </div>
            <p className="mt-4 text-sm muted">Gratuito, sem cartão de crédito e sem mensalidade.</p>
          </div>
          <div className="relative">
            <div className="card overflow-hidden p-0 shadow-xl">
              <div className="flex items-center gap-2 border-b border-ink/10 px-4 py-3">
                <span className="h-3 w-3 rounded-full bg-red-400" /><span className="h-3 w-3 rounded-full bg-amber-400" /><span className="h-3 w-3 rounded-full bg-emerald-400" />
              </div>
              <div className="grid grid-cols-3 gap-3 p-4">
                {['#e11d48', '#16a34a', '#4f46e5'].map((c, i) => (
                  <div key={c} className="rounded-xl border border-ink/10 p-3">
                    <div className="mb-2 h-8 w-8 rounded-lg" style={{ background: c }} />
                    <div className="h-2 w-3/4 rounded bg-ink/10" />
                    <div className="mt-1.5 h-2 w-1/2 rounded bg-ink/10" />
                    <div className="mt-3 rounded-md py-1.5 text-center text-[10px] font-semibold text-white" style={{ background: c }}>
                      {['Studio', 'Barbearia', 'Clínica'][i]}
                    </div>
                  </div>
                ))}
              </div>
              <p className="px-4 pb-4 text-center text-xs muted">Cada empresa com sua própria identidade visual.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="recursos" className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold">Tudo que seu negócio precisa</h2>
        <p className="mx-auto mt-2 max-w-2xl text-center muted">Salões, barbearias, clínicas, estúdios, consultórios, academias, pet shops e qualquer negócio que trabalha com horário marcado.</p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-5">
              <div className="mb-3 inline-flex rounded-xl bg-brand/10 p-2.5 text-brand"><f.icon className="h-5 w-5" /></div>
              <h3 className="font-semibold">{f.title}</h3>
              <p className="mt-1 text-sm muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-16 text-center">
        <h2 className="text-3xl font-bold">100% gratuito</h2>
        <p className="mx-auto mt-2 max-w-2xl muted">Todos os recursos liberados para o seu negócio, sem período de avaliação, sem cartão de crédito e sem mensalidade.</p>
        <ul className="mx-auto mt-6 grid max-w-2xl gap-2 text-left text-sm sm:grid-cols-2">
          {['Agenda e página de agendamento online', 'Clientes, serviços e equipe ilimitados', 'Personalização visual completa', 'Financeiro e relatórios', 'Notificações por WhatsApp', 'Permissões por perfil de acesso'].map((t) => (
            <li key={t} className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-brand" />{t}</li>
          ))}
        </ul>
        <Link to="/cadastro" className="btn btn-primary mt-8 px-6 py-3 text-base">Criar minha conta grátis</Link>
      </section>

      <footer className="border-t border-ink/10 py-8 text-center text-sm muted">
        © {new Date().getFullYear()} {PLATFORM}. Todos os direitos reservados.
      </footer>
    </PlatformShell>
  )
}
