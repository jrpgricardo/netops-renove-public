-- 0021 · Conectores e resultados de verificação (Incremento 1B, T309).
--
-- Duas entidades de tenant, sob RLS pelo par. A superfície é de DIAGNÓSTICO:
-- nada aqui guarda inventário, configuração ou backup, e a ausência dessas
-- rotas é verificada por teste de contrato (FR-031, SR-017).

-- ============================================================ pré-requisito
--
-- A chave estrangeira COMPOSTA de `connector` precisa de uma unicidade em
-- `credential (id, org_id, environment_id)`. `id` já é chave primária, então
-- esta restrição é redundante do ponto de vista de unicidade — e é exatamente
-- por isso que ela é barata. O que ela habilita é a FK composta, que torna
-- "credencial do MESMO ambiente" uma propriedade do banco em vez de um `where`
-- que alguém pode esquecer.
ALTER TABLE credential
  ADD CONSTRAINT credential_id_por_escopo UNIQUE (id, org_id, environment_id);

-- ============================================================ connector

CREATE TABLE connector (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Par obrigatório: conector é sempre de um tenant. Diferente de `alert`, aqui
  -- não existe escopo de sistema — um Nautobot pertence a um cliente.
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),

  kind           text NOT NULL CHECK (kind IN ('nautobot', 'oxidized')),
  base_url       text NOT NULL,

  credential_id  uuid NOT NULL,

  status         text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'arquivado')),
  timeout_ms     integer NOT NULL DEFAULT 5000 CHECK (timeout_ms BETWEEN 500 AND 30000),

  -- FR-045: alerta na TERCEIRA falha consecutiva; zera na primeira boa.
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_check_at  timestamptz,
  last_state     text,

  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  -- A CREDENCIAL É DO MESMO AMBIENTE, imposto pelo banco.
  --
  -- A spec traz "conector registrado com credencial de outro ambiente" como
  -- edge case explícito. Resolvê-lo com um `where` na aplicação seria
  -- disciplina de quem escreve a consulta; aqui é propriedade da tabela, e vale
  -- para todo caminho — inclusive script administrativo e migração futura.
  CONSTRAINT connector_credencial_do_mesmo_escopo
    FOREIGN KEY (credential_id, org_id, environment_id)
    REFERENCES credential (id, org_id, environment_id),

  -- HTTPS obrigatório: verificação em texto claro diz a quem escuta qual
  -- sistema o cliente usa, onde ele fica e quando falha.
  CONSTRAINT connector_https CHECK (base_url LIKE 'https://%'),

  -- ENDEREÇO SEM CREDENCIAL EMBUTIDA (FR-027).
  --
  -- `https://usuario:senha@host/` guardaria segredo em texto claro numa coluna
  -- comum — e a coluna não tem como saber que aquilo é segredo. A verificação
  -- olha só a AUTORIDADE (entre `https://` e a primeira barra): um `@` no
  -- caminho ou na query é legítimo, e recusá-lo barraria endereço válido.
  CONSTRAINT connector_sem_credencial_embutida
    CHECK (split_part(substring(base_url from 9), '/', 1) NOT LIKE '%@%'),

  -- Nem parâmetro de autenticação na query, pela mesma razão.
  CONSTRAINT connector_sem_token_na_query
    CHECK (base_url !~* '[?&](token|api_?key|password|secret|access_token)='),

  UNIQUE (org_id, environment_id, kind, base_url)
);

COMMENT ON TABLE connector IS
  'Nautobot ou Oxidized do cliente, por ambiente (1B). NÃO guarda valor de '
  'credencial — nem cifrado, nem hash, nem fragmento. Referencia o cofre.';
COMMENT ON COLUMN connector.credential_id IS
  'Credencial do MESMO par, imposto por chave estrangeira composta.';

ALTER TABLE connector ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector FORCE ROW LEVEL SECURITY;
CREATE POLICY connector_scope ON connector
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

CREATE INDEX connector_escopo ON connector (org_id, environment_id, status);

-- A aplicação registra, consulta e arquiva. Sem `DELETE`: arquivar preserva o
-- histórico, e a verificação em andamento quando o conector sai conclui e é
-- registrada como referente ao registro anterior (edge case da spec).
GRANT SELECT, INSERT, UPDATE ON connector TO netops_app;

-- ============================================================ connector_check

CREATE TABLE connector_check (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  connector_id   uuid NOT NULL REFERENCES connector(id),

  -- OS SETE ESTADOS de FR-029, em domínio fechado (ADR-0017). Um oitavo exige
  -- migração — que é onde a discussão deve acontecer, e não num `text` livre
  -- que aceita qualquer coisa.
  state          text NOT NULL CHECK (state IN (
                   'disponivel',
                   'indisponivel',
                   'erro_tls',
                   'falha_autenticacao',
                   'autorizacao_insuficiente',
                   'resposta_invalida',
                   'tempo_limite')),

  checked_at     timestamptz NOT NULL DEFAULT now(),
  duration_ms    integer NOT NULL CHECK (duration_ms >= 0),

  -- JÁ SANITIZADO no worker (SR-016). Sanitizar na apresentação protegeria
  -- apenas a tela, deixando o valor em claro em log, retentativa e exportação.
  sanitized_error text,
  correlation_id  text NOT NULL,

  -- Sucesso não tem erro, e falha tem: um sucesso com mensagem de erro seria
  -- contradição gravada, e quem consultasse depois não saberia em qual metade
  -- acreditar.
  CONSTRAINT connector_check_erro_coerente
    CHECK ((state = 'disponivel') = (sanitized_error IS NULL))
);

COMMENT ON TABLE connector_check IS
  'Resultado de verificação (1B). O erro já chega sanitizado do worker: sem '
  'credencial, token, cabeçalho, corpo bruto ou caminho interno.';

ALTER TABLE connector_check ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_check FORCE ROW LEVEL SECURITY;
CREATE POLICY connector_check_scope ON connector_check
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

CREATE INDEX connector_check_recente
  ON connector_check (connector_id, checked_at DESC);

-- Somente-adição, como a trilha: um resultado de verificação descreve um fato
-- que aconteceu. O expurgo por retenção é ato de plataforma, sob papel próprio.
GRANT SELECT, INSERT ON connector_check TO netops_app;

-- Retenção por tipo (FR-017): `connector_check` acompanha a política de
-- `audit_event` até que alguém decida outra coisa — declarar um tipo novo
-- exigiria estender o domínio de `retention_policy.scope_kind`, e essa decisão
-- não pertence a esta migração.

-- ============================================================ posse
--
-- A 0018 passou ao `netops_owner` as tabelas que existiam QUANDO ela rodou.
-- Tabela criada por migração posterior nasce do papel de bootstrap, e ficaria
-- fora do alcance do dono — que é quem precisa desabilitar trigger no descarte
-- e para quem `FORCE ROW LEVEL SECURITY` vale.
--
-- Toda migração que cria tabela a partir da 0018 precisa desta linha. O teste
-- `papeis-do-banco.spec.ts` reprova quando alguém esquece — e é ele que
-- transforma esta convenção em garantia.
ALTER TABLE connector       OWNER TO netops_owner;
ALTER TABLE connector_check OWNER TO netops_owner;
