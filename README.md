# AgendaFlex — SaaS multiempresas de agendamento

Plataforma white-label de agendamento online. Cada empresa tem o próprio painel, marca, cores, equipe, serviços,
clientes, agenda, financeiro e página pública (`/empresa/<endereco>`). O proprietário da plataforma administra tudo
pelo painel master (`/master`).

## Arquitetura

| Camada | Tecnologia |
|---|---|
| Banco | PostgreSQL 16 com **Row-Level Security** por empresa e restrição `EXCLUDE` anti-sobreposição |
| API | Node.js 22 + Express 5, validação com Zod, sessões no servidor (cookie httpOnly) |
| Frontend | React 19 + Vite + Tailwind, React Query, Recharts |

```
db/migrations/      esquema SQL (tabelas, RLS, planos iniciais)
server/src/
  routes/           auth, public (página do cliente), master, app/* (painel da empresa)
  services/         availability (cálculo de horários), appointments, notifications (WhatsApp), billing (Stripe)
  lib/              permissões, planos/limites, validadores, segurança, auditoria
  middleware/       autenticação, permissões, recursos do plano, CSRF
server/test/        testes de integração da API (banco real)
web/src/            telas (pages/app, pages/booking, pages/master, pages/public) e componentes
e2e/                teste de ponta a ponta no navegador (Playwright)
scripts/            backup e restauração
```

### Isolamento entre empresas (3 camadas)
1. **Banco**: toda tabela de empresa tem `tenant_id` e política RLS `FORCE`. A API conecta com o papel `agenda_app`,
   que não é dono das tabelas; cada requisição roda numa transação com `app.tenant_id` definido. Mesmo uma consulta
   sem filtro só enxerga a própria empresa (há teste provando isso).
2. **Chaves estrangeiras compostas** `(tenant_id, id)`: é impossível referenciar cliente/serviço/profissional de outra empresa.
3. **API**: empresa vem sempre da sessão (nunca do corpo da requisição); permissões e recursos do plano validados no servidor.

### Conflitos de horário
Cálculo de disponibilidade considera expediente da empresa e do profissional, pausas, feriados, bloqueios,
intervalo entre atendimentos, antecedência mínima e limite de dias. A garantia final é uma restrição
`EXCLUDE USING gist` no PostgreSQL: duas reservas simultâneas no mesmo horário resultam em uma só (testado com requisições concorrentes).

## Instalação

Pré-requisitos: Node.js 22+, PostgreSQL 15+.

```bash
sudo -u postgres psql <<'SQL'
CREATE USER agenda_owner WITH PASSWORD 'troque-esta-senha' BYPASSRLS;  -- migrações e backup
CREATE USER agenda_app   WITH PASSWORD 'troque-esta-senha';            -- aplicação (sujeita a RLS)
CREATE DATABASE agenda OWNER agenda_owner;
SQL
```

```bash
cp .env.example .env        # preencha URLs, APP_ENCRYPTION_KEY (openssl rand -hex 32), SMTP etc.
npm install
npm run migrate
npm run seed:master -- --email voce@seudominio.com --name "Seu Nome" --password "SenhaForte123"
npm run build
npm start                   # http://localhost:3000
```

Desenvolvimento com recarga automática: `npm run dev` (API na 3000, frontend Vite na 5173 com proxy).

Em produção use HTTPS (proxy reverso, ex.: Nginx/Caddy) e `NODE_ENV=production` — os cookies passam a ser `Secure`
e a aplicação exige `APP_ENCRYPTION_KEY` válida.

## Integrações

| Integração | Como ativar | Sem configuração |
|---|---|---|
| **E-mail (recuperação de senha)** | `SMTP_*` no `.env` | Em desenvolvimento o link aparece no log do servidor; em produção o e-mail não é enviado e o painel master mostra o aviso |
| **WhatsApp Business (Cloud API oficial da Meta)** | Cada empresa informa *Phone Number ID* e token em **Notificações** (token guardado com AES-256-GCM). Para mensagens fora da janela de 24h, cadastre templates aprovados na Meta com 6 variáveis: cliente, serviço, profissional, data, hora, empresa | Nada é enviado automaticamente. O botão "Enviar pelo WhatsApp" abre o `wa.me` com o texto do modelo para envio manual |
| **Cobrança recorrente (Stripe)** | `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET`; webhook em `POST /api/webhooks/stripe` (eventos `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted`) | Assinaturas e pagamentos são geridos manualmente no painel master |

Lembretes de WhatsApp são disparados por um job interno a cada 5 minutos, respeitando a antecedência configurada por empresa.

## Planos

Básico, Profissional e Premium são criados pela migração e **editáveis no painel master** (preço, recursos, limites,
dias de avaliação). Recursos e limites são verificados no servidor: equipe, relatórios, notificações, financeiro,
recursos avançados (auditoria, relatórios completos), permissões personalizadas e agendamentos recorrentes.

## Backup e recuperação

Imagens enviadas ficam no próprio banco, então um único dump cobre tudo.

```bash
bash scripts/backup.sh /caminho/backups      # agende diariamente no cron; mantém os 30 mais recentes
bash scripts/restore.sh /caminho/backups/agendaflex-AAAAMMDD-HHMMSS.dump
```

## Testes

```bash
npm test                                     # 32 testes de integração da API (banco real)
node e2e/e2e.mjs http://localhost:3000       # 17 etapas no navegador (requer servidor rodando com build)
```

Cobrem: cadastro de duas empresas, personalização isolada, profissionais e serviços por empresa, agendamento,
conflitos (inclusive concorrência), persistência, permissões por perfil, limites de plano, celular (sem
transbordo horizontal), isolamento por ID e por RLS, painel master (bloqueio, plano, exclusão segura), CSRF,
upload seguro e redefinição de senha.

## Segurança — resumo
- Senhas com bcrypt (custo 12); sessões no servidor, revogáveis (troca de senha, bloqueio, desativação encerram sessões).
- Cookies httpOnly + SameSite=Lax + cabeçalho anti-CSRF obrigatório; Helmet com CSP; rate limit em login/cadastro/agendamento público.
- Upload validado pela assinatura binária do arquivo (PNG/JPG/GIF/WEBP, até 3 MB).
- Trilha de auditoria imutável para o papel da aplicação (sem UPDATE/DELETE).
- Exclusão de empresa em duas etapas (exclusão reversível → remoção definitiva), ambas exigindo senha do master e digitação do endereço.
