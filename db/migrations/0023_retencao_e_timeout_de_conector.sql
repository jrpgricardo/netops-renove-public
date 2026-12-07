-- 0023 · Retenção de connector_check e tempo limite por ambiente (T338, T339).
--
-- Duas lacunas que a convergência do 1B apontou, e que têm a mesma forma: a
-- spec declarava e o banco não sustentava.

-- ================================================== T338 · retenção (FR-017)
--
-- A spec diz, em Key Entities, que o Resultado de Verificação de Conector é
-- "sujeito à política de retenção por tipo de dado do 1A". Não era: o domínio
-- de `scope_kind` não aceitava o tipo, e a tabela crescia sem limite. Uma
-- tabela somente-adição sem retenção não é uma garantia de integridade — é um
-- vazamento de disco com boa reputação.

ALTER TABLE retention_policy DROP CONSTRAINT IF EXISTS retention_policy_scope_kind_check;
ALTER TABLE retention_policy
  ADD CONSTRAINT retention_policy_scope_kind_check
  CHECK (scope_kind IN ('audit_event', 'session', 'alert', 'connector_check'));

COMMENT ON COLUMN retention_policy.scope_kind IS
  'Tipo de dado coberto: audit_event, session, alert ou connector_check. '
  'execution_record é RECUSADO — a entidade nasce no Incremento 2 (FR-017).';

-- O prazo é gravado NA LINHA, no momento da inserção, como em `audit_log`.
--
-- Calcular no descarte usaria a política de HOJE para julgar um registro de
-- ontem: mudar a política encurtaria retroativamente o que já estava guardado,
-- e retenção não pode ser meio de contornar imutabilidade (SR-009).
ALTER TABLE connector_check
  ADD COLUMN retention_until timestamptz;

-- As linhas que já existem recebem o padrão de 90 dias a partir da verificação.
-- Deixá-las nulas as tornaria invisíveis para o descarte — retenção infinita
-- por omissão, que é o oposto do que a política declara.
UPDATE connector_check SET retention_until = checked_at + interval '90 days'
 WHERE retention_until IS NULL;

ALTER TABLE connector_check ALTER COLUMN retention_until SET NOT NULL;

COMMENT ON COLUMN connector_check.retention_until IS
  'Prazo calculado na GRAVAÇÃO, a partir da política vigente. Calcular no '
  'descarte julgaria um registro antigo pela política de hoje.';

CREATE INDEX connector_check_retencao ON connector_check (retention_until);

-- ============================================ T339 · tempo limite por ambiente
--
-- FR-046 pede tempo limite "configurável por ambiente". O 1B entregou só por
-- conector: cada registro carregava o seu, e não havia de onde herdar. Numa
-- instalação com dezenas de conectores, mudar a política de tempo virava
-- dezenas de edições — e a que alguém esquecesse ficaria fora da política sem
-- aparecer em lugar nenhum.

ALTER TABLE environment
  ADD COLUMN connector_timeout_ms integer NOT NULL DEFAULT 5000
    CHECK (connector_timeout_ms BETWEEN 500 AND 30000);

COMMENT ON COLUMN environment.connector_timeout_ms IS
  'Tempo limite PADRÃO das verificações deste ambiente (FR-046). O conector '
  'sobrepõe quando declara o seu; NULO nele significa herdar daqui.';

-- `NULL` no conector passa a significar HERDA. O padrão da coluna sai junto: com
-- ele, um `insert` que omitisse o campo gravaria 5000 explícito e o conector
-- ficaria surdo a qualquer mudança do ambiente — herdando na aparência e fixo
-- no fato.
ALTER TABLE connector ALTER COLUMN timeout_ms DROP NOT NULL;
ALTER TABLE connector ALTER COLUMN timeout_ms DROP DEFAULT;

-- Os conectores existentes têm 5000 explícito, que é também o padrão do
-- ambiente. Passam a herdar: preservar o valor os deixaria fora da política do
-- ambiente desde o primeiro dia, e ninguém teria pedido isso.
UPDATE connector SET timeout_ms = NULL WHERE timeout_ms = 5000;

COMMENT ON COLUMN connector.timeout_ms IS
  'Sobreposição do tempo limite. NULO = herda de environment.connector_timeout_ms.';
