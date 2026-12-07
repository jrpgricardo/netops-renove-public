-- Incremento 1A.2 · Retenção por tipo de dado (FR-017, FR-018).
--
-- Até aqui a tabela tinha UMA linha por organização, com scope_kind preso a
-- 'audit_event' por CHECK. A retenção operacional completa exige prazos
-- distintos por tipo: sessões encerradas e alertas resolvidos não têm por que
-- viver o mesmo tempo que a trilha.
--
-- execution_record NÃO ENTRA neste incremento. A entidade nasce com a execução
-- contra equipamento, no Incremento 2; declarar política sobre dado que não
-- existe seria expurgo sem sujeito, e o teste correspondente não teria o que
-- exercitar. A chave composta acomoda o valor quando ele chegar, sem migração
-- de forma — e até lá o banco o RECUSA, para que a rota não precise confiar em
-- disciplina de quem chama (T163 devolve código próprio).
--
-- A REGRA QUE NÃO PODE SER INVERTIDA: quando mais de um prazo se aplica,
-- prevalece o MAIS LONGO (FR-017). Retenção não é meio de contornar
-- imutabilidade (SR-009). A invariante vive em lib/retention (T161) e é testada;
-- esta migração só abre a forma que a torna possível.

-- 1. O CHECK que prendia o tipo sai, e entra o domínio dos três valores aceitos.
ALTER TABLE retention_policy DROP CONSTRAINT IF EXISTS retention_policy_scope_kind_check;
ALTER TABLE retention_policy
  ADD CONSTRAINT retention_policy_scope_kind_check
  CHECK (scope_kind IN ('audit_event', 'session', 'alert'));

-- 2. Chave primária passa a ser o PAR. As linhas existentes já têm
--    scope_kind = 'audit_event' (era o único valor possível), então a troca não
--    duplica nem perde nenhuma.
ALTER TABLE retention_policy DROP CONSTRAINT retention_policy_pkey;
ALTER TABLE retention_policy ADD PRIMARY KEY (org_id, scope_kind);

-- 3. O DEFAULT sai: com mais de um tipo possível, deixar 'audit_event' implícito
--    faria um INSERT sem scope_kind gravar política de trilha por acidente. Quem
--    escreve declara sobre o quê.
ALTER TABLE retention_policy ALTER COLUMN scope_kind DROP DEFAULT;

COMMENT ON COLUMN retention_policy.scope_kind IS
  'Tipo de dado coberto: audit_event, session ou alert. execution_record é '
  'RECUSADO neste incremento — a entidade nasce no Incremento 2 (FR-017).';

-- A RLS de 0004 continua valendo sem alteração: a política `retention_scope`
-- filtra por org_id = current_org(), e a chave composta não muda o escopo do
-- isolamento. Reafirmado aqui para que a próxima leitura não precise conferir
-- em outro arquivo — trocar chave primária é o tipo de mudança que costuma
-- derrubar política de RLS sem que ninguém perceba.
