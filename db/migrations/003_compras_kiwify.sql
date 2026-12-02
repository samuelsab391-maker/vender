-- Compras recebidas da Kiwify (webhook). Cada compra aprovada libera o cadastro de UMA empresa
-- para o e-mail do comprador. Reembolso/chargeback bloqueia a empresa vinculada.
CREATE TABLE purchases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider      text NOT NULL DEFAULT 'kiwify',
  order_id      text NOT NULL,
  status        text NOT NULL CHECK (status IN ('paid','refunded','chargedback')),
  email         citext,
  customer_name text,
  product_name  text,
  tenant_id     uuid REFERENCES tenants(id) ON DELETE SET NULL,
  raw           jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, order_id)
);
CREATE INDEX purchases_email ON purchases(email);
CREATE TRIGGER purchases_touch BEFORE UPDATE ON purchases FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Registro de cada aviso recebido (auditoria e deduplicação de reenvios)
CREATE TABLE purchase_events (
  id          bigserial PRIMARY KEY,
  provider    text NOT NULL DEFAULT 'kiwify',
  order_id    text NOT NULL,
  event       text NOT NULL,
  raw         jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_events_order ON purchase_events(order_id);

-- Somente o modo de sistema (webhook, cadastro, painel master) acessa estas tabelas
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases FORCE ROW LEVEL SECURITY;
CREATE POLICY purchases_system ON purchases USING (app_bypass()) WITH CHECK (app_bypass());
ALTER TABLE purchase_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_events FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_events_system ON purchase_events USING (app_bypass()) WITH CHECK (app_bypass());
