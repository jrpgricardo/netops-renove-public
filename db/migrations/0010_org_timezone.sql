-- Incremento 1A.2 · Fuso horário da organização (FR-041, ADR-0012).
--
-- A janela operacional 8x5 é "no fuso configurado do cliente", e `organization`
-- não tinha esse dado. IANA e não deslocamento fixo: horário de verão é
-- resolvido pela base de fusos do sistema, e um `-03:00` fixo erraria metade do
-- ano em vários lugares.
--
-- POR QUE TRIGGER, E NÃO `CHECK` (decidido em 2026-08-28, ADR-0012):
--
--   * `CHECK` não aceita subconsulta, então `timezone IN (SELECT name FROM
--     pg_timezone_names)` é inválido;
--   * embrulhar a consulta numa função declarada `IMMUTABLE` MENTIRIA ao
--     planejador — a lista de fusos muda com a base de dados de fusos do
--     sistema operacional. Índices ou restaurações apoiados nessa mentira
--     ficariam inconsistentes em silêncio, que é a pior forma de ficar;
--   * validar só na aplicação foi rejeitado pela mesma razão que sustenta a
--     RLS: invariante que depende da disciplina de quem escreve a consulta não
--     é invariante. Por SQL direto, a coluna aceitaria qualquer texto.
--
-- O trigger valida onde o dado vive e recusa com CÓDIGO PRÓPRIO, nunca como
-- erro interno: quem recebe a recusa precisa saber que corrigiu o quê.

ALTER TABLE organization
  ADD COLUMN timezone text NOT NULL DEFAULT 'America/Sao_Paulo';

COMMENT ON COLUMN organization.timezone IS
  'Identificador IANA do fuso da organização (ADR-0012). Base da janela 8x5. '
  'Validado por trigger contra pg_timezone_names. Alteração exige org.update e '
  'é auditada; vale PROSPECTIVAMENTE — métricas já medidas guardam o fuso '
  'vigente na medição e não são recalculadas.';

CREATE OR REPLACE FUNCTION organization_timezone_valido()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Só valida quando o valor muda: um UPDATE que não toca no fuso não paga a
  -- consulta, e uma organização existente não é recusada por uma mudança na
  -- base de fusos do sistema que ela não causou.
  IF TG_OP = 'UPDATE' AND NEW.timezone IS NOT DISTINCT FROM OLD.timezone THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone) THEN
    -- 22023 = invalid_parameter_value. A mensagem descreve a REGRA e nomeia o
    -- campo; não ecoa o valor recebido, pelo mesmo hábito que vale para os
    -- demais erros do produto.
    RAISE EXCEPTION 'fuso_horario_invalido'
      USING ERRCODE = '22023',
            DETAIL  = 'organization.timezone precisa ser um identificador IANA reconhecido',
            HINT    = 'consulte pg_timezone_names para os valores aceitos';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION organization_timezone_valido() IS
  'Valida organization.timezone contra pg_timezone_names (ADR-0012). Existe '
  'como trigger porque CHECK não aceita subconsulta e declarar IMMUTABLE uma '
  'função que lê a lista de fusos do sistema seria mentira ao planejador.';

CREATE TRIGGER organization_timezone_valido_trg
  BEFORE INSERT OR UPDATE OF timezone ON organization
  FOR EACH ROW
  EXECUTE FUNCTION organization_timezone_valido();
