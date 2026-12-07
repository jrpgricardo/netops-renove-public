-- 0016 · O par de escopo da trilha é invariante DO BANCO (B-013).
--
-- A REGRA, em uma linha: ou os dois são nulos, ou os dois estão preenchidos.
--
--   evento de SISTEMA  → org_id IS NULL     AND environment_id IS NULL
--   evento de TENANT   → org_id IS NOT NULL AND environment_id IS NOT NULL
--   meio escopo        → recusado pelo banco, sempre, para todo papel
--
-- POR QUE MEIO ESCOPO É PIOR QUE UM ERRO COMUM.
--
-- A política `audit_scope` compara `environment_id = current_env()`. Com
-- `environment_id` nulo a comparação é NULL — nunca verdadeira. A linha
-- também não é de sistema, porque sistema exige os DOIS nulos. Resultado: o
-- registro existe, ocupa espaço, conta em auditoria, e **nenhuma sessão o
-- enxerga**. Numa trilha somente-adição isso é definitivo: não há `UPDATE` que
-- conserte, para nenhum papel, por decisão de FR-014.
--
-- POR QUE NO BANCO, E NÃO NA APLICAÇÃO.
--
-- Validar em `recordAudit` protegeria só quem passa por `recordAudit`. A trilha
-- é escrita também por script administrativo, por migração e por caminho futuro
-- que ninguém escreveu ainda — e é exatamente o caminho não previsto que produz
-- a linha órfã. O mesmo raciocínio de FR-004 para o isolamento por organização:
-- a garantia mora onde ninguém consegue passar por fora.
--
-- `alert` (0013) já carregava esta restrição desde que nasceu. `audit_log` não,
-- porque em 0003 `environment_id` era opcional e a consequência ainda não tinha
-- aparecido. Apareceu em 2026-08-29, ao redigir a 0015.
--
-- SOBRE LINHAS JÁ GRAVADAS EM MEIO ESCOPO: não há conserto possível — a trilha
-- não aceita `UPDATE` nem `DELETE`. Por isso a verificação vem ANTES e falha
-- com uma mensagem que diz o que fazer, em vez de deixar o `ALTER TABLE`
-- reprovar com "check constraint is violated by some row", que não diz nada
-- sobre quais linhas nem por quê.

DO $$
DECLARE
  orfas bigint;
BEGIN
  SELECT count(*) INTO orfas
    FROM audit_log
   WHERE (org_id IS NULL) <> (environment_id IS NULL);

  IF orfas > 0 THEN
    RAISE EXCEPTION
      'trilha com % linha(s) em meio escopo; a restrição não pode ser aplicada. '
      'A trilha é somente-adição e essas linhas não podem ser corrigidas nem '
      'removidas pela aplicação: a decisão é administrativa, sob papel separado. '
      'Consulte: select id, org_id, environment_id, action, occurred_at from '
      'audit_log where (org_id is null) <> (environment_id is null);', orfas;
  END IF;
END $$;

ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_escopo_coerente
  CHECK ((org_id IS NULL) = (environment_id IS NULL));

-- `environment_id` continua sem `NOT NULL`, e é assim que tem de ser: o nulo
-- carrega significado — é o escopo de SISTEMA de 0015. Uma coluna obrigatória
-- proibiria justamente o caso que a migração anterior tornou possível.
