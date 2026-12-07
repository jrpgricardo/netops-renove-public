-- Incremento 1A.2 · Revogação irreversível de identidade de serviço (FR-033, ADR-0010).
--
-- A migração 0009 garantia COERÊNCIA entre `status` e `revoked_at`, mas não
-- garantia DIREÇÃO: um UPDATE direto podia levar uma identidade revogada de
-- volta a 'ativa', bastando limpar a data junto. O script administrativo de
-- T119 recusa esse caminho, mas a garantia vivia só nele — e regra que vive só
-- no script não vale sob `psql` aberto, que é exatamente o contexto em que
-- alguém mexe nesta tabela.
--
-- "Revogada nunca volta" passa a ser propriedade do BANCO, imposta inclusive
-- para o papel dono. É a mesma postura da revogação de credencial no 1A.1: não
-- existe reativação, existe registrar uma identidade nova.
--
-- POR QUE UM TRIGGER, e não um CHECK: CHECK enxerga apenas a linha resultante,
-- e 'ativa' é um estado perfeitamente válido. O que precisa ser recusado é a
-- TRANSIÇÃO — e transição exige comparar OLD com NEW, que só o trigger vê.

CREATE OR REPLACE FUNCTION service_identity_revogacao_irreversivel()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'revogada' THEN
    -- Nenhum caminho de volta. Nem mudando o status, nem limpando a data, nem
    -- "corrigindo" a impressão de um certificado que não deveria mais valer.
    IF NEW.status <> 'revogada' THEN
      RAISE EXCEPTION 'revogacao_irreversivel'
        USING ERRCODE = '23514',
              DETAIL  = 'identidade de serviço revogada não retorna a ativa',
              HINT    = 'registre uma identidade nova; a revogada permanece como registro';
    END IF;

    IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
      -- O momento da revogação é o que a trilha registrou. Reescrevê-lo faria
      -- a tabela discordar da trilha, e quem investiga não saberia qual crer.
      RAISE EXCEPTION 'revogacao_irreversivel'
        USING ERRCODE = '23514',
              DETAIL  = 'a data de revogação não pode ser alterada';
    END IF;

    IF NEW.fingerprint_sha256 IS DISTINCT FROM OLD.fingerprint_sha256 THEN
      -- Rotacionar o certificado de uma identidade revogada seria ressuscitá-la
      -- por uma porta lateral: a linha continuaria 'revogada', mas passaria a
      -- apontar para um certificado em uso.
      RAISE EXCEPTION 'revogacao_irreversivel'
        USING ERRCODE = '23514',
              DETAIL  = 'não se rotaciona certificado de identidade revogada';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION service_identity_revogacao_irreversivel() IS
  'Impede que identidade revogada volte a ativa, que a data de revogação seja '
  'reescrita, ou que o certificado seja rotacionado depois da revogação. Vale '
  'inclusive para o papel dono: a garantia é do banco, não do script (T119).';

-- Sem cláusula de papel: o trigger vale para TODO MUNDO. Um trigger que o dono
-- contorna não contém o caminho pelo qual a reativação aconteceria.
CREATE TRIGGER service_identity_revogacao_irreversivel_trg
  BEFORE UPDATE ON service_identity
  FOR EACH ROW
  EXECUTE FUNCTION service_identity_revogacao_irreversivel();

-- DELETE não é bloqueado aqui de propósito: remover a linha é assunto de
-- retenção administrativa, sob decisão própria, e não o caminho de reativação
-- que este trigger fecha. A aplicação não tem DELETE nesta tabela (0009).
