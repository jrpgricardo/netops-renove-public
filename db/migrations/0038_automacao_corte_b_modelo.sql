-- 0038 · Incremento 5 / Corte B · modelo de execução governada (D-5-B-01…10).
--
-- Herda 0035–0037 (Corte A) sem os reabrir. `aprovado` deixa de ser terminal:
-- passa a ser a origem da execução via `automation_execution`. Catálogo de
-- playbooks, janela de mudança e limite de escrita por fornecedor entram
-- como piloto fechado (D-5-B-06): somente cisco_ios_xe+vlan e
-- fortios+firewall_policy. Worker não recebe GRANT em nenhuma tabela aqui
-- (ADR-0030 / ADR-0032).

-- ============================================================
-- 1. automation_plan · estados pós-aprovado (D-5-B, data-model §Máquina de estados)
-- ============================================================

ALTER TABLE automation_plan DROP CONSTRAINT IF EXISTS automation_plan_status_check;
ALTER TABLE automation_plan
  ADD CONSTRAINT automation_plan_status_check
  CHECK (status IN (
    -- Corte A (inalterado)
    'rascunho', 'aguardando_aprovacao', 'requer_revisao',
    'aprovado', 'reprovado', 'expirado', 'cancelado',
    -- Corte B (D-5-B) · pós-aprovado
    'em_execucao', 'executado', 'executado_parcial',
    'falhou', 'pos_checagem_falhou', 'cancelado_execucao'
  ));

-- SR-085 revisto: `aprovado` sai da lista de terminais (agora dá origem à
-- execução via automation_execution). Os terminais de execução entram.
CREATE OR REPLACE FUNCTION forbid_automation_plan_terminal_transition()
RETURNS trigger AS $$
BEGIN
  IF OLD.status IN (
       'reprovado', 'expirado', 'cancelado',
       'executado', 'executado_parcial', 'falhou',
       'pos_checagem_falhou', 'cancelado_execucao'
     )
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'plano terminal imutável (SR-085)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Trigger já existe (0035, automation_plan_terminal_status) e referencia esta
-- função por nome; CREATE OR REPLACE basta, sem recriar o trigger.

-- ============================================================
-- 2. automation_playbook · catálogo tipado (D-5-B-05, D-5-B-06)
-- ============================================================

CREATE TABLE automation_playbook (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES organization(id),
  environment_id      uuid NOT NULL REFERENCES environment(id),
  slug                text NOT NULL,
  name                text NOT NULL,
  purpose             text NOT NULL DEFAULT '',
  playbook_type       text NOT NULL,
  -- Piloto fechado (D-5-B-06): nenhuma outra classe de comando é catalogável.
  command_class       text NOT NULL CHECK (command_class IN ('vlan', 'firewall_policy')),
  platforms           text[] NOT NULL DEFAULT '{}',
  risk                text NOT NULL DEFAULT 'baixo' CHECK (risk IN ('baixo', 'medio', 'alto')),
  parameter_schema    jsonb NOT NULL DEFAULT '{}'::jsonb,
  precheck_ids        text[] NOT NULL DEFAULT '{}',
  postcheck_ids       text[] NOT NULL DEFAULT '{}',
  rollback_declared   boolean NOT NULL DEFAULT false,
  rollback_mode       text NOT NULL DEFAULT 'humano' CHECK (rollback_mode IN ('automatico', 'humano')),
  rollback_conditions text,
  -- Identificador de job template no AWX; nunca uma credencial (D-5-B-10 A).
  awx_job_template_id text NOT NULL,
  active              boolean NOT NULL DEFAULT true,
  -- Versão imutável por linha (D-5-B-05 A); nova versão = nova linha.
  version             integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by          uuid NOT NULL REFERENCES app_user(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, environment_id, slug, version),
  CONSTRAINT ck_automation_playbook_rollback_alto
    CHECK (risk <> 'alto' OR rollback_declared)
);

COMMENT ON CONSTRAINT ck_automation_playbook_rollback_alto ON automation_playbook IS
  'Risco alto exige rollback_declared=true; publicação sem isso é 422 rollback_nao_declarado.';

-- Piloto fechado por linha: plataformas restritas ao par vendor/classe
-- aprovado, e classe alinhada à plataforma que a executa (D-5-B-06).
CREATE OR REPLACE FUNCTION forbid_automation_playbook_invalid_pilot()
RETURNS trigger AS $$
BEGIN
  IF NOT (NEW.platforms <@ ARRAY['cisco_ios_xe', 'fortios']::text[]) THEN
    RAISE EXCEPTION 'playbook fora do piloto de plataformas cisco_ios_xe/fortios (D-5-B-06)';
  END IF;
  IF NEW.command_class = 'vlan' AND NOT ('cisco_ios_xe' = ANY (NEW.platforms)) THEN
    RAISE EXCEPTION 'command_class vlan exige plataforma cisco_ios_xe no piloto (D-5-B-06)';
  END IF;
  IF NEW.command_class = 'firewall_policy' AND NOT ('fortios' = ANY (NEW.platforms)) THEN
    RAISE EXCEPTION 'command_class firewall_policy exige plataforma fortios no piloto (D-5-B-06)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER automation_playbook_pilot_scope
  BEFORE INSERT OR UPDATE ON automation_playbook
  FOR EACH ROW EXECUTE FUNCTION forbid_automation_playbook_invalid_pilot();

-- ============================================================
-- 3. automation_change_window · janela de mudança (D-5-B-03)
-- ============================================================

CREATE TABLE automation_change_window (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES organization(id),
  environment_id    uuid NOT NULL REFERENCES environment(id),
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  justification     text NOT NULL,
  risk_scope        text[] NOT NULL DEFAULT '{}',
  -- Texto ou FK de playbook de rollback; sem campo de ticket/ITSM neste corte.
  rollback_plan_ref text,
  created_by        uuid NOT NULL REFERENCES app_user(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_automation_change_window_periodo CHECK (ends_at > starts_at)
);

-- ============================================================
-- 4. automation_execution · execução AWX governada (D-5-B-01, 02, 08)
-- ============================================================

CREATE TABLE automation_execution (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                   uuid NOT NULL REFERENCES organization(id),
  environment_id           uuid NOT NULL REFERENCES environment(id),
  plan_id                  uuid NOT NULL REFERENCES automation_plan(id),
  playbook_id              uuid NOT NULL REFERENCES automation_playbook(id),
  -- Obrigatória na ida (aplicação); rollback automático pós-falha pode correr
  -- fora da janela e sem window_id, documentado em auditoria (D-5-B-03 A).
  window_id                uuid REFERENCES automation_change_window(id),
  status                   text NOT NULL DEFAULT 'enfileirado'
    CHECK (status IN (
      'enfileirado', 'precheck', 'em_execucao', 'pos_checagem',
      'sucesso', 'sucesso_parcial', 'falhou', 'pos_checagem_falhou',
      'cancelado', 'rollback_pendente', 'rollback_em_execucao',
      'rollback_concluido', 'rollback_falhou'
    )),
  -- Id externo do job no AWX; nunca uma URL com segredo embutido.
  awx_job_id               text,
  correlation_id           text NOT NULL,
  requested_by             uuid NOT NULL REFERENCES app_user(id),
  -- D-5-B-02 B: segregação de funções — trigger abaixo garante executed_by ≠
  -- plan.created_by. Aprovador do plano PODE executar.
  executed_by              uuid NOT NULL REFERENCES app_user(id),
  compensates_execution_id uuid REFERENCES automation_execution(id),
  precheck_result          jsonb,
  postcheck_result         jsonb,
  -- Concluídos / falhos / não iniciados; sucesso_parcial MUST NOT ser sucesso.
  partial_targets          jsonb,
  started_at               timestamptz,
  finished_at              timestamptz,
  -- D-5-B-08: now + 30 min no momento do enfileiramento.
  timeout_at               timestamptz NOT NULL DEFAULT (now() + interval '30 minutes'),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

-- D-5-B-02 B: executor nunca pode ser quem solicitou o plano em execução.
CREATE OR REPLACE FUNCTION forbid_automation_execution_same_requester()
RETURNS trigger AS $$
DECLARE
  v_plan_created_by uuid;
BEGIN
  SELECT created_by INTO v_plan_created_by
    FROM automation_plan
   WHERE id = NEW.plan_id;

  IF v_plan_created_by IS NOT NULL AND NEW.executed_by = v_plan_created_by THEN
    RAISE EXCEPTION 'executor não pode ser o solicitante do plano (D-5-B-02)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER automation_execution_segregacao
  BEFORE INSERT OR UPDATE ON automation_execution
  FOR EACH ROW EXECUTE FUNCTION forbid_automation_execution_same_requester();

-- ============================================================
-- 5. automation_vendor_write_limit · piloto fechado (D-5-B-06)
-- ============================================================

CREATE TABLE automation_vendor_write_limit (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  vendor         text NOT NULL,
  command_class  text NOT NULL,
  -- Ausência de linha = negado por padrão; lista vazia = nenhuma escrita.
  allowed        boolean NOT NULL DEFAULT false,
  updated_by     uuid REFERENCES app_user(id),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, environment_id, vendor, command_class),
  CONSTRAINT ck_automation_vendor_write_limit_piloto
    CHECK ((vendor, command_class) IN (
      ('cisco_ios_xe', 'vlan'),
      ('fortios', 'firewall_policy')
    ))
);

COMMENT ON CONSTRAINT ck_automation_vendor_write_limit_piloto ON automation_vendor_write_limit IS
  'Piloto fechado (D-5-B-06): qualquer outra combinação vendor/classe é rejeitada na origem.';

-- ============================================================
-- 6. RLS · par organização + ambiente (mesmo padrão de 0035)
-- ============================================================

ALTER TABLE automation_playbook ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_playbook FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_playbook_scope ON automation_playbook
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_change_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_change_window FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_change_window_scope ON automation_change_window
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_execution ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_execution FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_execution_scope ON automation_execution
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_vendor_write_limit ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_vendor_write_limit FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_vendor_write_limit_scope ON automation_vendor_write_limit
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

-- ============================================================
-- 7. GRANTs netops_app · sem BYPASSRLS, sem DELETE na trilha operacional
-- ============================================================

GRANT SELECT, INSERT ON automation_playbook TO netops_app;
-- Seletivo: nunca slug/version/command_class/platforms/awx_job_template_id
-- (identidade e piloto do catálogo são imutáveis por linha).
GRANT UPDATE (active, purpose, rollback_conditions, updated_at)
  ON automation_playbook TO netops_app;
REVOKE DELETE ON automation_playbook FROM netops_app;

GRANT SELECT, INSERT ON automation_change_window TO netops_app;
-- Encerrar janela antecipadamente: só ends_at, nunca o restante do registro.
GRANT UPDATE (ends_at) ON automation_change_window TO netops_app;
REVOKE DELETE ON automation_change_window FROM netops_app;

GRANT SELECT, INSERT ON automation_execution TO netops_app;
GRANT UPDATE (
  status, awx_job_id, precheck_result, postcheck_result,
  partial_targets, started_at, finished_at, updated_at
) ON automation_execution TO netops_app;
REVOKE DELETE ON automation_execution FROM netops_app;

GRANT SELECT, INSERT, UPDATE ON automation_vendor_write_limit TO netops_app;
REVOKE DELETE ON automation_vendor_write_limit FROM netops_app;

ALTER TABLE automation_playbook OWNER TO netops_owner;
ALTER TABLE automation_change_window OWNER TO netops_owner;
ALTER TABLE automation_execution OWNER TO netops_owner;
ALTER TABLE automation_vendor_write_limit OWNER TO netops_owner;
