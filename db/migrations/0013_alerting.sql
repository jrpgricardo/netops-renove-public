-- Incremento 1A.2 · Alertas, destino de webhook e estado de entrega (FR-043, ADR-0011).
--
-- TRÊS TABELAS COM POSTURAS DE ISOLAMENTO DIFERENTES na mesma migração, e é aqui
-- que um erro passa despercebido. Cada escolha está comentada onde ela acontece:
--
--   webhook_endpoint  RLS pelo par  — entidade de tenant, como todas as outras
--   webhook_delivery  RLS pelo par  — herda o escopo do endpoint
--   alert             RLS pelo par, MAS aceita escopo nulo (alerta de sistema)

-- ---------------------------------------------------------------- endpoints
CREATE TABLE webhook_endpoint (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  url            text NOT NULL CHECK (url LIKE 'https://%'),
  -- CAMINHO no cofre, nunca o valor. Rotacionar é rotação, jamais leitura.
  secret_ref     text NOT NULL,
  status         text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'desativado')),
  timeout_ms     integer NOT NULL DEFAULT 5000 CHECK (timeout_ms > 0),
  max_attempts   integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN webhook_endpoint.secret_ref IS
  'Referência no cofre para assinar o payload — NUNCA o valor (SR-008).';

ALTER TABLE webhook_endpoint ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoint FORCE ROW LEVEL SECURITY;
CREATE POLICY webhook_endpoint_scope ON webhook_endpoint
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

-- ---------------------------------------------------------------- alertas
CREATE TABLE alert (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULOS quando é alerta de ESCOPO DE SISTEMA. Nulo aqui significa "sistema",
  -- e não "escopo desconhecido" — a diferença precisa ser legível para quem
  -- consulta, e é o que a política abaixo trata explicitamente.
  org_id         uuid REFERENCES organization(id),
  environment_id uuid REFERENCES environment(id),
  component      text NOT NULL CHECK (component IN ('trilha', 'cofre', 'worker', 'banco')),
  severity       text NOT NULL CHECK (severity IN ('critico', 'atencao')),
  state          text NOT NULL DEFAULT 'aberto'
                   CHECK (state IN ('aberto', 'reconhecido', 'resolvido')),
  -- true enquanto o evento de auditoria correspondente não pôde ser gravado.
  -- A indisponibilidade da trilha gera alerta na PRIMEIRA ocorrência (FR-043), e
  -- se a trilha está fora, o registro do alerta não pode depender dela — seria
  -- circular. A drenagem (T165) leva o evento quando ela voltar.
  audit_pending  boolean NOT NULL DEFAULT false,
  audit_event_id text,
  runbook_ref    text NOT NULL,
  first_seen_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at    timestamptz,
  correlation_id text NOT NULL,

  -- Escopo é o PAR ou nada: meio escopo não existe.
  CONSTRAINT alert_escopo_coerente
    CHECK ((org_id IS NULL) = (environment_id IS NULL)),
  -- Resolvido tem data; não resolvido não tem.
  CONSTRAINT alert_resolucao_coerente
    CHECK ((state = 'resolvido') = (resolved_at IS NOT NULL)),
  -- Drenado tem o id do evento na trilha; pendente não tem.
  CONSTRAINT alert_drenagem_coerente
    CHECK (NOT (audit_pending AND audit_event_id IS NOT NULL))
);

COMMENT ON TABLE alert IS
  'Ocorrência de alerta (FR-043). org_id/environment_id NULOS significam escopo '
  'de SISTEMA, não escopo desconhecido. Somente-adição para o estado inicial; '
  'transição para reconhecido e resolvido é permitida e auditada — diferente da '
  'trilha, um alerta descreve situação em curso, e situação muda.';

ALTER TABLE alert ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert FORCE ROW LEVEL SECURITY;

-- A política trata o nulo EXPLICITAMENTE. Uma política ingênua
-- (`org_id = current_org()`) esconderia todo alerta de sistema de todo mundo,
-- porque NULL = <qualquer coisa> é NULL, nunca verdadeiro. O modo de falha seria
-- "alerta que ninguém vê" — silencioso, e justamente no alerta que mais importa:
-- o de indisponibilidade da trilha nasce em escopo de sistema.
CREATE POLICY alert_scope ON alert
  USING (
    (org_id IS NULL AND environment_id IS NULL)
    OR (org_id = current_org() AND environment_id = current_env())
  )
  WITH CHECK (
    (org_id IS NULL AND environment_id IS NULL)
    OR (org_id = current_org() AND environment_id = current_env())
  );

CREATE INDEX alert_scope_time ON alert (org_id, environment_id, first_seen_at DESC);
-- Fila da drenagem: quem procura alertas pendentes procura poucos, e só eles.
CREATE INDEX alert_audit_pending ON alert (first_seen_at) WHERE audit_pending;

-- ---------------------------------------------------------------- entregas
CREATE TABLE webhook_delivery (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organization(id),
  environment_id  uuid NOT NULL REFERENCES environment(id),
  alert_id        uuid NOT NULL REFERENCES alert(id),
  endpoint_id     uuid NOT NULL REFERENCES webhook_endpoint(id),
  attempt         integer NOT NULL CHECK (attempt > 0),
  state           text NOT NULL CHECK (state IN ('pendente', 'entregue', 'falhou', 'desistiu')),
  http_status     integer,
  -- CATEGORIA, nunca a mensagem crua: o texto de erro de um destino externo
  -- pode conter o que esse destino resolveu ecoar, e isso não entra no nosso
  -- banco (ADR-0011).
  error_kind      text CHECK (error_kind IN ('timeout', 'rede', 'tls', 'recusado')),
  attempted_at    timestamptz NOT NULL DEFAULT now(),
  next_attempt_at timestamptz,

  UNIQUE (alert_id, endpoint_id, attempt)
);

COMMENT ON COLUMN webhook_delivery.error_kind IS
  'Classificação fechada do erro. NUNCA a mensagem crua do destino externo.';

-- org_id e environment_id são redundantes com o endpoint, e é deliberado: a RLS
-- precisa filtrar sem JOIN. Uma política que dependesse de subconsulta ao
-- endpoint seria mais frágil e mais lenta no caminho que mais importa.
ALTER TABLE webhook_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_delivery FORCE ROW LEVEL SECURITY;
CREATE POLICY webhook_delivery_scope ON webhook_delivery
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

CREATE INDEX webhook_delivery_alert ON webhook_delivery (alert_id, attempt);

-- ---------------------------------------------------------------- privilégios
-- A aplicação lê e escreve alerta e endpoint (rotas de T170 e T172) e registra
-- tentativas de entrega. DELETE não é concedido em lugar nenhum: alerta e
-- entrega são histórico operacional, e sair do sistema é assunto da retenção
-- por tipo (0012), sob papel dono.
GRANT SELECT, INSERT, UPDATE ON alert TO netops_app;
GRANT SELECT, INSERT, UPDATE ON webhook_endpoint TO netops_app;
GRANT SELECT, INSERT, UPDATE ON webhook_delivery TO netops_app;
REVOKE DELETE ON alert, webhook_endpoint, webhook_delivery FROM netops_app;
