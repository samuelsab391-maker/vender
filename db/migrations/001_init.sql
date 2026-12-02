-- AgendaFlex — esquema inicial
-- Isolamento multiempresa: toda tabela de empresa possui tenant_id e Row-Level Security.
-- O papel de aplicação (agenda_app) NÃO é dono das tabelas, logo está sujeito às políticas RLS.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS citext;

-- Funções auxiliares de contexto ---------------------------------------------
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_bypass() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.bypass_rls', true), '') = 'on'
$$;

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

-- Plataforma -------------------------------------------------------------------
CREATE TABLE platform_admins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  interval    text NOT NULL DEFAULT 'month' CHECK (interval IN ('month','year')),
  features    jsonb NOT NULL DEFAULT '{}'::jsonb,
  limits      jsonb NOT NULL DEFAULT '{}'::jsonb,
  trial_days  integer NOT NULL DEFAULT 14,
  active      boolean NOT NULL DEFAULT true,
  public      boolean NOT NULL DEFAULT true,
  sort        integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER plans_touch BEFORE UPDATE ON plans FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        citext NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,48}[a-z0-9])$'),
  name        text NOT NULL,
  legal_name  text,
  document    text,
  email       citext,
  phone       text,
  address     text,
  timezone    text NOT NULL DEFAULT 'America/Sao_Paulo',
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked','deleted')),
  blocked_reason text,
  plan_id     uuid REFERENCES plans(id),
  branding    jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  deleted_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER tenants_touch BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Política padrão de isolamento -------------------------------------------------
-- Aplicada a todas as tabelas com tenant_id (ver bloco DO no final do arquivo).

CREATE TABLE subscriptions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id            uuid NOT NULL REFERENCES plans(id),
  status             text NOT NULL CHECK (status IN ('trialing','active','past_due','canceled')),
  price_cents        integer NOT NULL,
  current_period_end timestamptz,
  trial_ends_at      timestamptz,
  gateway            text NOT NULL DEFAULT 'manual',
  gateway_customer_id     text,
  gateway_subscription_id text,
  canceled_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX subscriptions_one_open ON subscriptions(tenant_id) WHERE status <> 'canceled';
CREATE TRIGGER subscriptions_touch BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE subscription_payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  amount_cents    integer NOT NULL CHECK (amount_cents >= 0),
  status          text NOT NULL CHECK (status IN ('paid','pending','failed','refunded')),
  method          text NOT NULL DEFAULT 'manual',
  reference       text,
  paid_at         timestamptz,
  period_start    date,
  period_end      date,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Usuários das empresas --------------------------------------------------------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  email         citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('owner','admin','manager','staff')),
  staff_id      uuid,
  active        boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_tenant ON users(tenant_id);
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE role_permissions (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('admin','manager','staff')),
  permissions text[] NOT NULL,
  PRIMARY KEY (tenant_id, role)
);

-- Sessões (servidor) e recuperação de senha. kind: user | master | client
CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text NOT NULL UNIQUE,
  kind        text NOT NULL CHECK (kind IN ('user','master','client')),
  subject_id  uuid NOT NULL,
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
  ip          text,
  user_agent  text,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_subject ON sessions(subject_id);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('user','master')),
  subject_id  uuid NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Arquivos (imagens) — guardados no banco para persistência e backup únicos.
CREATE TABLE files (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  mime        text NOT NULL,
  size        integer NOT NULL,
  data        bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Profissionais ----------------------------------------------------------------
CREATE TABLE staff (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  specialty   text,
  bio         text,
  email       citext,
  phone       text,
  photo_url   text,
  color       text NOT NULL DEFAULT '#6366f1',
  active      boolean NOT NULL DEFAULT true,
  bookable_online boolean NOT NULL DEFAULT true,
  sort        integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE TRIGGER staff_touch BEFORE UPDATE ON staff FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
ALTER TABLE users ADD CONSTRAINT users_staff_fk FOREIGN KEY (tenant_id, staff_id) REFERENCES staff(tenant_id, id) ON DELETE SET NULL (staff_id);

-- Expediente individual: múltiplos intervalos por dia (os vãos são as pausas).
CREATE TABLE staff_hours (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id    uuid NOT NULL,
  weekday     smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time  time NOT NULL,
  end_time    time NOT NULL CHECK (end_time > start_time),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX staff_hours_staff ON staff_hours(staff_id, weekday);

-- Bloqueios de agenda (staff_id nulo = empresa toda)
CREATE TABLE time_blocks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id    uuid,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL CHECK (ends_at > starts_at),
  reason      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX time_blocks_range ON time_blocks(tenant_id, starts_at, ends_at);

CREATE TABLE holidays (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  date        date NOT NULL,
  name        text NOT NULL,
  UNIQUE (tenant_id, date)
);

-- Serviços -----------------------------------------------------------------------
CREATE TABLE service_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  sort        integer NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE services (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id  uuid,
  name         text NOT NULL,
  description  text,
  image_url    text,
  price_cents  integer NOT NULL CHECK (price_cents >= 0),
  duration_min integer NOT NULL CHECK (duration_min BETWEEN 5 AND 720),
  active       boolean NOT NULL DEFAULT true,
  bookable_online boolean NOT NULL DEFAULT true,
  sort         integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES service_categories(tenant_id, id) ON DELETE SET NULL (category_id)
);
CREATE TRIGGER services_touch BEFORE UPDATE ON services FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE staff_services (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id    uuid NOT NULL,
  service_id  uuid NOT NULL,
  PRIMARY KEY (staff_id, service_id),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id) ON DELETE CASCADE
);

-- Clientes (CRM) -----------------------------------------------------------------
CREATE TABLE clients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  phone         text NOT NULL,          -- somente dígitos, com DDI
  email         citext,
  birth_date    date,
  notes         text,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','vip','blocked')),
  password_hash text,                   -- cadastro opcional na página pública
  whatsapp_opt_in boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, phone)
);
CREATE INDEX clients_name ON clients(tenant_id, lower(name));
CREATE TRIGGER clients_touch BEFORE UPDATE ON clients FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Agendamentos -------------------------------------------------------------------
CREATE TABLE appointments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code          text NOT NULL,                 -- código curto exibido ao cliente
  manage_token  text NOT NULL,                 -- hash do token de gerenciamento público
  client_id     uuid NOT NULL,
  service_id    uuid NOT NULL,
  staff_id      uuid NOT NULL,
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  blocked_until timestamptz NOT NULL,          -- ends_at + intervalo entre atendimentos
  status        text NOT NULL DEFAULT 'scheduled'
                CHECK (status IN ('scheduled','confirmed','completed','canceled','no_show')),
  price_cents   integer NOT NULL CHECK (price_cents >= 0),
  notes         text,
  source        text NOT NULL DEFAULT 'admin' CHECK (source IN ('admin','public')),
  cancel_reason text,
  recurrence_group uuid,
  reminder_sent_at timestamptz,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at AND blocked_until >= ends_at),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, client_id)  REFERENCES clients(tenant_id, id),
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id),
  FOREIGN KEY (tenant_id, staff_id)   REFERENCES staff(tenant_id, id),
  -- Garantia definitiva contra conflito: um profissional não pode ter dois atendimentos ativos sobrepostos.
  CONSTRAINT appointments_no_overlap EXCLUDE USING gist (
    staff_id WITH =,
    tstzrange(starts_at, blocked_until, '[)') WITH &&
  ) WHERE (status IN ('scheduled','confirmed'))
);
CREATE INDEX appointments_tenant_start ON appointments(tenant_id, starts_at);
CREATE INDEX appointments_client ON appointments(client_id);
CREATE TRIGGER appointments_touch BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Financeiro ---------------------------------------------------------------------
CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id uuid,
  client_id      uuid,
  description    text NOT NULL,
  amount_cents   integer NOT NULL CHECK (amount_cents > 0),
  method         text NOT NULL CHECK (method IN ('cash','pix','credit','debit','transfer','other')),
  status         text NOT NULL CHECK (status IN ('paid','pending','refunded')),
  paid_at        timestamptz,
  due_date       date,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE SET NULL (appointment_id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES clients(tenant_id, id) ON DELETE SET NULL (client_id)
);
CREATE INDEX payments_tenant_date ON payments(tenant_id, paid_at);
CREATE TRIGGER payments_touch BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE expenses (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  description  text NOT NULL,
  category     text NOT NULL DEFAULT 'Geral',
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  date         date NOT NULL,
  paid         boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_tenant_date ON expenses(tenant_id, date);

-- Notificações / WhatsApp ----------------------------------------------------------
CREATE TABLE message_templates (
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event         text NOT NULL CHECK (event IN ('confirmation','reminder','cancellation','reschedule','thanks')),
  enabled       boolean NOT NULL DEFAULT true,
  body          text NOT NULL,
  wa_template_name text,            -- nome do template aprovado na Meta (envio fora da janela de 24h)
  wa_template_lang text NOT NULL DEFAULT 'pt_BR',
  PRIMARY KEY (tenant_id, event)
);

CREATE TABLE whatsapp_configs (
  tenant_id        uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  provider         text NOT NULL DEFAULT 'meta_cloud' CHECK (provider IN ('meta_cloud')),
  enabled          boolean NOT NULL DEFAULT false,
  phone_number_id  text,
  access_token_enc text,           -- criptografado com AES-256-GCM (APP_ENCRYPTION_KEY)
  reminder_hours   integer NOT NULL DEFAULT 24 CHECK (reminder_hours BETWEEN 1 AND 72),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id uuid,
  channel        text NOT NULL DEFAULT 'whatsapp',
  event          text NOT NULL,
  recipient      text NOT NULL,
  body           text NOT NULL,
  status         text NOT NULL CHECK (status IN ('sent','failed','skipped')),
  error          text,
  provider_message_id text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE SET NULL (appointment_id)
);
CREATE INDEX notifications_tenant ON notifications(tenant_id, created_at DESC);

-- Auditoria ------------------------------------------------------------------------
CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
  actor_type  text NOT NULL,
  actor_id    uuid,
  actor_name  text,
  action      text NOT NULL,
  entity      text,
  entity_id   text,
  meta        jsonb,
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_tenant ON audit_logs(tenant_id, created_at DESC);

-- RLS ---------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subscriptions','subscription_payments','users','role_permissions','files','staff','staff_hours',
    'time_blocks','holidays','service_categories','services','staff_services','clients','appointments',
    'payments','expenses','message_templates','whatsapp_configs','notifications'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (app_bypass() OR tenant_id = app_tenant_id())
      WITH CHECK (app_bypass() OR tenant_id = app_tenant_id())$p$, t);
  END LOOP;
END $$;

-- audit_logs: empresas leem apenas os seus; inserção permitida quando o tenant bate (ou bypass)
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_isolation ON audit_logs
  USING (app_bypass() OR tenant_id = app_tenant_id())
  WITH CHECK (app_bypass() OR tenant_id = app_tenant_id());

-- Sessões e resets só são acessados no modo de sistema
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY sessions_system ON sessions USING (app_bypass()) WITH CHECK (app_bypass());
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets FORCE ROW LEVEL SECURITY;
CREATE POLICY resets_system ON password_resets USING (app_bypass()) WITH CHECK (app_bypass());
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_admins FORCE ROW LEVEL SECURITY;
CREATE POLICY admins_system ON platform_admins USING (app_bypass()) WITH CHECK (app_bypass());

-- tenants: a empresa enxerga apenas a própria linha; leituras públicas (por slug) passam pelo modo de sistema
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenants_isolation ON tenants
  USING (app_bypass() OR id = app_tenant_id())
  WITH CHECK (app_bypass() OR id = app_tenant_id());

-- Planos iniciais (editáveis pelo painel master) ------------------------------------
INSERT INTO plans (code, name, description, price_cents, features, limits, sort) VALUES
('basic', 'Básico', 'Agenda, clientes, serviços e personalização visual.', 4990,
 '{"staff":false,"reports":false,"notifications":false,"finance":false,"advanced":false,"custom_permissions":false,"recurring":false}',
 '{"max_staff":1,"max_users":2,"max_services":20,"max_clients":500,"max_appointments_month":300}', 1),
('pro', 'Profissional', 'Tudo do Básico + equipe, relatórios, notificações e financeiro.', 9990,
 '{"staff":true,"reports":true,"notifications":true,"finance":true,"advanced":false,"custom_permissions":true,"recurring":false}',
 '{"max_staff":10,"max_users":15,"max_services":100,"max_clients":5000,"max_appointments_month":3000}', 2),
('premium', 'Premium', 'Todos os recursos, relatórios completos e limites ampliados.', 19990,
 '{"staff":true,"reports":true,"notifications":true,"finance":true,"advanced":true,"custom_permissions":true,"recurring":true}',
 '{"max_staff":100,"max_users":150,"max_services":1000,"max_clients":100000,"max_appointments_month":50000}', 3);

-- Privilégios do papel de aplicação ------------------------------------------------
GRANT USAGE ON SCHEMA public TO agenda_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO agenda_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO agenda_app;
REVOKE UPDATE, DELETE ON audit_logs FROM agenda_app;  -- trilha de auditoria imutável para a aplicação
