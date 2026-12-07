-- 0029 · Copiloto IA — tabelas de conversa e views RAG autorizadas (Incremento 4).
--
-- ADR-0023 (somente consulta) · ADR-0025 (views como ÚNICA superfície RAG) ·
-- ADR-0026 (envelope + auditoria).
--
-- DUAS FAMÍLIAS DE OBJETO NESTA MIGRAÇÃO, com posturas diferentes:
--
--   copilot_conversation / copilot_message / copilot_query_audit
--     Tabelas de TENANT, RLS pelo par como todas as outras desde a 0002.
--
--   copilot_v_*
--     Views SOMENTE-LEITURA sobre tabelas JÁ protegidas por RLS. Rodam sob
--     `netops_owner`, que desde a 0018 é NOBYPASSRLS — a política da tabela
--     base continua valendo através da view, porque quem a avalia é a mesma
--     sessão com o mesmo `app.current_org`/`app.current_env` fixado. Uma view
--     de dono com BYPASSRLS seria um vazamento silencioso; não é o caso aqui.
--
--   copilot_source_catalog
--     Catálogo de REFERÊNCIA, como `vendor`/`platform` (0024): sem org_id, sem
--     RLS. Toda organização lê o mesmo mapa domínio→ação→view — ele descreve a
--     plataforma, não o cliente.
--
-- REGRA DE OURO DAS VIEWS (ADR-0025): cada uma expõe SÓ a allowlist de colunas
-- de `data-model.md`. Nenhuma delas projeta segredo, credencial, cabeçalho,
-- corpo bruto ou identificador de sessão — e nenhuma faz SELECT em tabela fora
-- da lista abaixo. Toda view carrega `observed_at`, alias uniforme do timestamp
-- mais relevante do domínio: é o que permite ao retriever genérico
-- (`lib/copilot/retrievers/generic.ts`) ordenar e calcular frescor sem
-- conhecer o nome de coluna de cada tabela de origem.

-- ============================================================ copilot_conversation

CREATE TABLE copilot_conversation (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  user_id        uuid NOT NULL REFERENCES app_user(id),
  -- Resumo sanitizado e opcional (data-model.md). Gerado localmente a partir
  -- da primeira pergunta — nunca do provedor LLM, que no MVP é mock.
  title          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  archived_at    timestamptz
);

COMMENT ON TABLE copilot_conversation IS
  'Conversa do Copiloto (Inc 4). Usuário só lista/lê a PRÓPRIA — a RLS recorta '
  'o par org/ambiente, e o filtro por user_id na rota é o que impede o gestor '
  'de ler a thread de outro operador no MESMO par (FR-011, SR-007).';

ALTER TABLE copilot_conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE copilot_conversation FORCE ROW LEVEL SECURITY;
CREATE POLICY copilot_conversation_scope ON copilot_conversation
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE INDEX copilot_conversation_usuario ON copilot_conversation (user_id, updated_at DESC);

-- ============================================================ copilot_message

CREATE TABLE copilot_message (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES copilot_conversation(id) ON DELETE CASCADE,
  -- Denormalizado para a RLS filtrar SEM join à conversa (mesmo raciocínio de
  -- `webhook_delivery` na 0013): política que depende de subconsulta é mais
  -- frágil e mais lenta no caminho que mais importa.
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  role             text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  -- Sanitizado antes de chegar aqui: mensagem `assistant` nunca guarda prompt
  -- bruto, e `envelope_json` é o que carrega fatos/inferências/fontes.
  content_markdown text NOT NULL,
  envelope_json    jsonb,
  correlation_id   text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  -- Só resposta do assistente carrega envelope — uma mensagem de usuário com
  -- envelope seria um turno inventado que ninguém pediu.
  CONSTRAINT copilot_message_envelope_somente_assistente
    CHECK (envelope_json IS NULL OR role = 'assistant')
);

COMMENT ON COLUMN copilot_message.envelope_json IS
  'Schema Zod de apps/web/lib/copilot/envelope.ts (ADR-0026) — validado ANTES '
  'de persistir. Nunca contém prompt bruto nem segredo.';

ALTER TABLE copilot_message ENABLE ROW LEVEL SECURITY;
ALTER TABLE copilot_message FORCE ROW LEVEL SECURITY;
CREATE POLICY copilot_message_scope ON copilot_message
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE INDEX copilot_message_conversa ON copilot_message (conversation_id, created_at);

-- ============================================================ copilot_query_audit

-- Registro DENORMALIZADO para métrica e investigação (data-model.md) — espelha
-- o evento `copilot.query` da trilha, não o substitui. `audit_log` continua
-- sendo a fonte de verdade fail-closed (SR-011); esta tabela existe para
-- consulta operacional rápida (latência, domínios) sem varrer `params_masked`.
CREATE TABLE copilot_query_audit (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES organization(id),
  environment_id    uuid NOT NULL REFERENCES environment(id),
  user_id           uuid NOT NULL REFERENCES app_user(id),
  correlation_id    text NOT NULL,
  domains_requested text[] NOT NULL DEFAULT '{}',
  domains_granted   text[] NOT NULL DEFAULT '{}',
  outcome           text NOT NULL CHECK (outcome IN ('sucesso', 'negado', 'erro')),
  latency_ms        integer,
  token_count_in    integer,
  token_count_out   integer,
  created_at        timestamptz NOT NULL DEFAULT now(),

  UNIQUE (correlation_id)
);

ALTER TABLE copilot_query_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE copilot_query_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY copilot_query_audit_scope ON copilot_query_audit
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

-- ============================================================ copilot_source_catalog

-- Catálogo de REFERÊNCIA (ADR-0025): domínio → ação RBAC → view allowlisted.
-- Sem org_id, sem RLS — como `vendor`/`platform` (0024). O registry em
-- `lib/copilot/registry.ts` ESPELHA esta tabela em código, de propósito: é ele
-- que o orquestrador consulta antes de abrir transação nenhuma, e divergência
-- entre os dois é o que o teste de contrato de retrievers existe para pegar.
CREATE TABLE copilot_source_catalog (
  domain      text PRIMARY KEY,
  rbac_action text NOT NULL,
  view_name   text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO copilot_source_catalog (domain, rbac_action, view_name) VALUES
  ('device',        'device.read',    'copilot_v_device'),
  ('validation',    'device.read',    'copilot_v_validation'),
  ('discovery',     'device.read',    'copilot_v_discovery'),
  ('alert',         'alert.read',     'copilot_v_alert'),
  ('connector',     'connector.read', 'copilot_v_connector'),
  ('sync',          'sync.read',      'copilot_v_sync_run'),
  ('candidate',     'sync.read',      'copilot_v_reconciliation_candidate'),
  ('audit_summary', 'audit.read',     'copilot_v_audit_summary');

-- ============================================================ copilot_v_device
--
-- Allowlist (data-model.md): id, name, site, management_address,
-- management_port, vendor_id, platform_id, serial_number, origin,
-- inventory_state, validation_state, nautobot_external_id, created_at,
-- updated_at, last_validated_at. Dispositivo arquivado não é fonte de
-- diagnóstico corrente — o Copiloto não citaria um equipamento fora de uso
-- como se fosse candidato à próxima ação.
CREATE VIEW copilot_v_device AS
SELECT
  id,
  name,
  site,
  management_address,
  management_port,
  vendor_id,
  platform_id,
  serial_number,
  origin,
  inventory_state,
  validation_state,
  nautobot_external_id,
  created_at,
  updated_at,
  last_validated_at,
  coalesce(last_validated_at, updated_at) AS observed_at
FROM device
WHERE archived_at IS NULL;

-- ============================================================ copilot_v_validation
--
-- Allowlist: id, device_id, outcome, category, started_at, finished_at — SEM
-- `sanitized_error` bruto além do já sanitizado na origem, e SEM
-- `resolved_addresses`/`job_jti`, que não agregam fato ao diagnóstico e
-- ampliariam a superfície sem necessidade. `verdict` é o `outcome` do
-- data-model; `sanitized_error` (já uma CATEGORIA, nunca mensagem crua —
-- 0027) é a `category`.
CREATE VIEW copilot_v_validation AS
SELECT
  id,
  device_id,
  verdict AS outcome,
  sanitized_error AS category,
  started_at,
  finished_at,
  coalesce(finished_at, started_at) AS observed_at
FROM validation_attempt;

-- ============================================================ copilot_v_discovery
--
-- Allowlist: id, device_id, kind, summary, observed_at. `discovery_result` não
-- tem essas duas colunas por nome — `kind` é fixo (única forma de descoberta
-- do Inc 2) e `summary` é um resumo textual OSSIFICADO a partir dos campos já
-- autorizados. `discovery_raw` (conteúdo redigido de baixo nível) fica de FORA
-- de propósito: entrar aqui seria o dump que ADR-0025 proíbe por padrão.
CREATE VIEW copilot_v_discovery AS
SELECT
  id,
  device_id,
  'inventario' AS kind,
  nullif(
    concat_ws(' · ',
      nullif(reported_hostname, ''),
      nullif(reported_vendor, ''),
      nullif(reported_model, ''),
      nullif(os_version, ''),
      CASE WHEN serial_number IS NOT NULL THEN 'serial ' || serial_number END,
      CASE WHEN interface_count IS NOT NULL THEN interface_count || ' interface(s)' END,
      CASE WHEN partial THEN 'coleta parcial' END
    ),
    ''
  ) AS summary,
  collected_at AS observed_at
FROM discovery_result;

-- ============================================================ copilot_v_alert
--
-- Allowlist: id, severity, status, title, first_seen_at, resolved_at,
-- correlation_id. `alert` não tem `title` — sintetizado a partir de
-- `component`/`runbook_ref`. `component`/`subject_id` entram ALÉM da
-- allowlist documentada porque são o que permite ao retriever correlacionar
-- alerta a conector (US2/US3) sem abrir uma segunda tabela — nenhum dos dois
-- carrega segredo ou identificador de outro tenant. A política da tabela base
-- já trata `org_id`/`environment_id` nulos como escopo de SISTEMA (0013): a
-- view herda esse comportamento sem replicar a lógica.
CREATE VIEW copilot_v_alert AS
SELECT
  id,
  severity,
  state AS status,
  component,
  subject_id,
  runbook_ref,
  (CASE WHEN component = 'conector' THEN 'Conector' ELSE initcap(component) END
    || ' — ' || runbook_ref) AS title,
  first_seen_at,
  resolved_at,
  correlation_id,
  coalesce(resolved_at, first_seen_at) AS observed_at
FROM alert;

-- ============================================================ copilot_v_connector
--
-- Allowlist: id, kind, base_url (HOST apenas), status, last_check_at. O
-- estado ADR-0017 (`last_state`) e a sequência de falhas consecutivas já vivem
-- na própria tabela `connector` desde a 0021 — sem join a `connector_check`, e
-- sem expor `credential_id` nem o `base_url` inteiro (que a 0021 já impede de
-- carregar credencial embutida, mas o CAMINHO ainda pode revelar topologia
-- interna que o contexto do LLM não precisa).
CREATE VIEW copilot_v_connector AS
SELECT
  id,
  kind,
  regexp_replace(base_url, '^https://([^/]+).*$', '\1') AS host,
  status,
  last_state,
  consecutive_failures,
  last_check_at,
  coalesce(last_check_at, updated_at) AS observed_at
FROM connector;

-- ============================================================ copilot_v_sync_run
--
-- Allowlist: id, connector_id, status, summary (JSON sanitizado), started_at,
-- finished_at. `sync_item` não existe como tabela própria (0028) — os
-- contadores por execução (`imported_count`, `linked_count`,
-- `conflict_count`, `candidate_count`, `error_summary`) já vivem em
-- `sync_run` e são exatamente o "resumo" que `plan.md` descreve.
CREATE VIEW copilot_v_sync_run AS
SELECT
  id,
  connector_id,
  status,
  jsonb_build_object(
    'imported_count',  imported_count,
    'linked_count',    linked_count,
    'conflict_count',  conflict_count,
    'candidate_count', candidate_count,
    'error_summary',   error_summary
  ) AS summary,
  started_at,
  finished_at,
  correlation_id,
  coalesce(finished_at, started_at) AS observed_at
FROM sync_run;

-- ============================================================ copilot_v_reconciliation_candidate
--
-- Allowlist: id, status, local_device_id, nautobot_external_id, created_at.
-- `nautobot_name`/`nautobot_site` entram ALÉM da lista documentada porque já
-- são exibidos ao operador na UI de reconciliação (Inc 3A) sob o mesmo RBAC
-- (`sync.read`) — repeti-los aqui não amplia o que o perfil já podia ver.
CREATE VIEW copilot_v_reconciliation_candidate AS
SELECT
  id,
  status,
  local_device_id,
  nautobot_external_id,
  nautobot_name,
  nautobot_site,
  created_at,
  resolved_at,
  created_at AS observed_at
FROM reconciliation_candidate;

-- ============================================================ copilot_v_audit_summary
--
-- Allowlist: id, action, outcome, target_type, target_id, occurred_at,
-- correlation_id — params via ALLOWLIST de auditoria. `params_masked` JÁ é o
-- resultado de `redact()` (FR-013): a lista de permissão por ação foi aplicada
-- NA GRAVAÇÃO, então reexpor a coluna aqui não amplia superfície nenhuma — é
-- o mesmo dado que `GET /api/audit` já devolve sob `audit.read`.
CREATE VIEW copilot_v_audit_summary AS
SELECT
  id::text AS id,
  action,
  outcome,
  target_type,
  target_id,
  params_masked,
  correlation_id,
  occurred_at,
  occurred_at AS observed_at
FROM audit_log;

-- ============================================================ privilégios

-- As três tabelas de conversa: a aplicação lê, grava e (só a conversa) marca
-- arquivada — nunca apaga. Sair do banco é retenção (T637), sob papel dono.
GRANT SELECT, INSERT, UPDATE ON copilot_conversation TO netops_app;
REVOKE DELETE ON copilot_conversation FROM netops_app;

-- Mensagem é somente-adição, como a trilha: um turno já respondido não muda.
GRANT SELECT, INSERT ON copilot_message TO netops_app;
REVOKE UPDATE, DELETE ON copilot_message FROM netops_app;

-- Métrica denormalizada: somente-adição, mesma razão de `connector_check`.
GRANT SELECT, INSERT ON copilot_query_audit TO netops_app;
REVOKE UPDATE, DELETE ON copilot_query_audit FROM netops_app;

-- Catálogo de referência: só leitura. Mudar o mapa domínio→view é migração,
-- não caminho de aplicação.
GRANT SELECT ON copilot_source_catalog TO netops_app;

GRANT SELECT ON
  copilot_v_device, copilot_v_validation, copilot_v_discovery, copilot_v_alert,
  copilot_v_connector, copilot_v_sync_run, copilot_v_reconciliation_candidate,
  copilot_v_audit_summary
TO netops_app;

-- ============================================================ posse
--
-- Reafirmado por convenção (0021+): a migração já roda sob `netops_owner`
-- (db/migrate.ts), então as tabelas nascem dele — esta linha é defensiva,
-- para que `papeis-do-banco.spec.ts` nunca precise descobrir do jeito difícil
-- que uma migração futura rodou sob outro papel de bootstrap.
ALTER TABLE copilot_conversation OWNER TO netops_owner;
ALTER TABLE copilot_message      OWNER TO netops_owner;
ALTER TABLE copilot_query_audit  OWNER TO netops_owner;
ALTER TABLE copilot_source_catalog OWNER TO netops_owner;
