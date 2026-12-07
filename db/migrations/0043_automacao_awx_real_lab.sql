-- 0043 · Incremento 6 / AWX Real (laboratorio) · W1-W2 (T1021, T1030-T1032).
--
-- Herda 0035-0042 sem os reabrir. Este corte NAO cria estado novo na maquina
-- de plano/execucao (Corte B permanece) -- cria GUARDAS que impedem sair de
-- 'aprovado' sem alinhamento AWX e sem alvo de laboratorio (D-6-01...12,
-- todas aprovadas como A pelo PM Ricardo em 2026-09-13).
--
-- Proibicoes que valem para todo este arquivo: nenhuma coluna de token,
-- senha, private key ou URL com credencial embutida; nenhum GRANT ao worker
-- (ADR-0030); trilha somente-adicao (0039/0040 continuam a fonte do CHECK de
-- audit_log, apenas estendido aqui).

-- ============================================================
-- 1. automation_playbook · extensao homologacao (D-6-04, D-6-07)
-- ============================================================

ALTER TABLE automation_playbook
  ADD COLUMN content_hash text,
  ADD COLUMN homologation_status text NOT NULL DEFAULT 'rascunho'
    CHECK (homologation_status IN ('rascunho', 'homologado', 'revogado')),
  ADD COLUMN rollback_playbook_id uuid REFERENCES automation_playbook(id),
  -- D-6-01 A: so laboratorio neste incremento -- todo playbook catalogado e
  -- lab_only=true. Um incremento futuro que abrir producao precisa de nova
  -- decisao PM para relaxar este invariante, nao de um patch silencioso.
  ADD COLUMN lab_only boolean NOT NULL DEFAULT true;

ALTER TABLE automation_playbook
  ADD CONSTRAINT ck_automation_playbook_lab_only CHECK (lab_only = true);

COMMENT ON CONSTRAINT ck_automation_playbook_lab_only ON automation_playbook IS
  'D-6-01 A: piloto so laboratorio neste incremento. Relaxar exige nova decisao PM, nao migracao silenciosa.';

COMMENT ON COLUMN automation_playbook.content_hash IS
  'SHA-256 do playbook Ansible homologado (D-6-04 A). Nunca o conteudo binario -- so o hash.';
COMMENT ON COLUMN automation_playbook.homologation_status IS
  'So homologado e executavel (D-6-07 A). rascunho/revogado bloqueiam launch no pre-check.';

-- Publicar com homologation_status='homologado' exige content_hash
-- preenchido (D-6-07 A) -- o playbook nao deveria ser homologavel sem o hash
-- que ancora o gate de drift. Documentado aqui porque o publish de catalogo
-- ainda nao tem rota propria neste corte (T1030 e so a extensao de coluna);
-- a funcao que vier a homologar/publicar DEVE chamar esta guarda antes do
-- UPDATE.

-- Seletivo: homologacao e workflow administrativo, nao puramente imutavel
-- como slug/version/command_class (que continuam fora de qualquer GRANT).
GRANT UPDATE (content_hash, homologation_status, rollback_playbook_id)
  ON automation_playbook TO netops_app;

-- ============================================================
-- 2. automation_awx_instance · registro de saude (D-6-01, D-6-02, D-6-12, FR-110)
-- ============================================================

CREATE TABLE automation_awx_instance (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES organization(id),
  environment_id    uuid NOT NULL REFERENCES environment(id),
  -- Nome operacional, nunca hostname/IP (SR-114).
  label             text NOT NULL DEFAULT 'awx-lab',
  -- Tag de imagem pinada (D-6-12 A) -- nao e segredo.
  version_pin       text,
  -- Audience da claim de callback (D-5-B-09) -- nao e segredo.
  callback_audience text,
  status            text NOT NULL DEFAULT 'declarada'
    CHECK (status IN ('declarada', 'saudavel', 'indisponivel', 'desalinhada')),
  last_health_at    timestamptz,
  updated_by        uuid REFERENCES app_user(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- Uma instancia por par org+ambiente (data-model.md, automation_awx_instance).
  UNIQUE (org_id, environment_id)
);

COMMENT ON TABLE automation_awx_instance IS
  'Registro de saude/metadados do AWX dedicado ao par (D-6-01/02). PROIBIDO: coluna de token, senha, private key ou URL com credencial -- AWX_BASE_URL/AWX_TOKEN continuam runtime (OpenBao/env).';

-- ============================================================
-- 3. automation_inventory_binding · alvo de laboratorio (D-6-01, D-6-03, FR-112, FR-117)
-- ============================================================

CREATE TABLE automation_inventory_binding (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  device_id      uuid NOT NULL REFERENCES device(id),
  -- Piloto fechado (D-6-01 A): so as duas classes de simulador do incremento.
  lab_class      text NOT NULL
    CHECK (lab_class IN ('simulador_iosxe_vlan', 'simulador_fortios_policy')),
  -- Nome logico no inventario estatico do AWX -- nunca IP/host literal (ADR-0036).
  inventory_name text NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  created_by     uuid NOT NULL REFERENCES app_user(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, environment_id, device_id, lab_class)
);

COMMENT ON TABLE automation_inventory_binding IS
  'Vinculo device NetOps -> inventario AWX de laboratorio (FR-112). Ausencia de binding ativo e alvo_nao_laboratorio no pre-check (FR-117), mesmo com allowlist de destino valida.';
COMMENT ON COLUMN automation_inventory_binding.inventory_name IS
  'Nome logico no inventario estatico como codigo -- nunca IP, CIDR ou hostname versionado (ADR-0036).';

-- ============================================================
-- 4. automation_playbook_alignment · snapshot do gate de drift (D-6-04, FR-115)
-- ============================================================

CREATE TABLE automation_playbook_alignment (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id             uuid NOT NULL REFERENCES organization(id),
  environment_id     uuid NOT NULL REFERENCES environment(id),
  playbook_id        uuid NOT NULL REFERENCES automation_playbook(id),
  instance_id        uuid REFERENCES automation_awx_instance(id),
  template_found     boolean NOT NULL,
  hash_matches       boolean NOT NULL,
  inventory_lab_only boolean NOT NULL,
  result             text NOT NULL
    CHECK (result IN ('alinhado', 'awx_drift', 'motor_indisponivel')),
  checked_at         timestamptz NOT NULL DEFAULT now(),
  -- Usuario (uuid como texto) ou 'system' quando a checagem roda sem ator humano.
  checked_by         text NOT NULL
);

CREATE INDEX automation_playbook_alignment_playbook_checked
  ON automation_playbook_alignment (org_id, environment_id, playbook_id, checked_at DESC);

COMMENT ON TABLE automation_playbook_alignment IS
  'Snapshot do ultimo gate de drift (FR-115). NAO e cache de autorizacao -- o launch revalida na propria transacao (data-model.md).';

-- ============================================================
-- 5. RLS · par organizacao + ambiente (mesmo padrao de 0038/0041)
-- ============================================================

ALTER TABLE automation_awx_instance ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_awx_instance FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_awx_instance_scope ON automation_awx_instance
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_inventory_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_inventory_binding FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_inventory_binding_scope ON automation_inventory_binding
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_playbook_alignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_playbook_alignment FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_playbook_alignment_scope ON automation_playbook_alignment
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

-- ============================================================
-- 6. GRANTs netops_app · sem BYPASSRLS, sem DELETE onde e trilha/registro
-- ============================================================

GRANT SELECT, INSERT, UPDATE (status, last_health_at, label, version_pin, callback_audience, updated_by, updated_at)
  ON automation_awx_instance TO netops_app;
REVOKE DELETE ON automation_awx_instance FROM netops_app;

GRANT SELECT, INSERT ON automation_inventory_binding TO netops_app;
-- "Desativar" binding e UPDATE (active=false), nunca DELETE -- historico do
-- vinculo permanece consultavel (paridade com automation_vendor_write_limit
-- antes de 0042, que preferiu substituicao por linha nova a apagar sem traco).
GRANT UPDATE (active, inventory_name, updated_at) ON automation_inventory_binding TO netops_app;
REVOKE DELETE ON automation_inventory_binding FROM netops_app;

-- Somente-adicao: snapshot de drift nunca e editado ou apagado.
GRANT SELECT, INSERT ON automation_playbook_alignment TO netops_app;
REVOKE UPDATE, DELETE ON automation_playbook_alignment FROM netops_app;

ALTER TABLE automation_awx_instance OWNER TO netops_owner;
ALTER TABLE automation_inventory_binding OWNER TO netops_owner;
ALTER TABLE automation_playbook_alignment OWNER TO netops_owner;

-- ============================================================
-- 7. audit_log · novos action_type (somente-adicao sobre 0039/0040)
-- ============================================================

ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_automation_action_check;

ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_automation_action_check
  CHECK (
    (
      action NOT LIKE 'automation.plan.%'
      OR action IN (
        'automation.plan.created',
        'automation.plan.submitted',
        'automation.plan.awareness_confirmed',
        'automation.plan.conflict_detected',
        'automation.plan.requires_review',
        'automation.plan.approved',
        'automation.plan.rejected',
        'automation.plan.expired',
        'automation.plan.cancelled',
        'automation.plan.auto_approve_denied'
      )
    )
    AND (
      action NOT LIKE 'automation.catalog.%'
      OR action IN (
        'automation.catalog.published',
        -- Incremento 6 (T1021, T1030-T1032) -- gate de drift AWX real.
        'automation.catalog.aligned',
        'automation.catalog.drift'
      )
    )
    AND (
      action NOT LIKE 'automation.execution.%'
      OR action IN (
        'automation.execution.denied',
        'automation.execution.started',
        'automation.execution.callback',
        'automation.execution.cancelled',
        'automation.execution.completed',
        'automation.execution.partial',
        -- Incremento 6 -- deny especifico de alvo/alinhamento fora do laboratorio.
        'automation.execution.denied_lab'
      )
    )
    AND (
      action NOT LIKE 'automation.rollback.%'
      OR action IN (
        'automation.rollback.started',
        'automation.rollback.completed'
      )
    )
    AND (
      action NOT LIKE 'automation.window.%'
      OR action IN (
        'automation.window.created'
      )
    )
    AND (
      action NOT LIKE 'automation.vendor_limit.%'
      OR action IN (
        'automation.vendor_limit.updated'
      )
    )
    AND (
      action NOT LIKE 'automation.secret_%'
      OR action IN (
        'automation.secret_access'
      )
    )
    AND (
      -- Incremento 6 -- saude do motor AWX de laboratorio (T1021).
      action NOT LIKE 'automation.awx.%'
      OR action IN (
        'automation.awx.health'
      )
    )
    AND (
      -- Incremento 6 -- binding de inventario de laboratorio (T1031).
      action NOT LIKE 'automation.inventory.%'
      OR action IN (
        'automation.inventory.binding_updated'
      )
    )
  );

COMMENT ON CONSTRAINT audit_log_automation_action_check ON audit_log IS
  'Acoes automation.* Corte A/B + secret_access (W6) + awx.health/catalog.aligned/catalog.drift/execution.denied_lab/inventory.binding_updated (Incremento 6, T1021-T1035) somente quando declaradas.';
