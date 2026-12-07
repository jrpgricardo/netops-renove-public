-- Incremento 1A.2 · Identidade de serviço (FR-033, SR-005, ADR-0010).
--
-- Sustenta a fronteira autenticada: a APLICAÇÃO verifica aqui quem chama antes
-- de emitir a claim interna que o worker valida. Quem consulta esta tabela é
-- sempre a aplicação — o worker NÃO acessa o banco (FR-019), e é justamente
-- essa ausência que torna a ingestão verificada o único caminho de um evento
-- dele até a trilha.
--
-- SEM `org_id`, e isso é deliberado. Identidade de serviço é da INSTALAÇÃO, não
-- de um tenant: o mesmo worker atende todas as organizações. Amarrar identidade
-- a organização convidaria ao erro de deduzir escopo do certificado — que é
-- exatamente o que FR-020 e SR-005 proíbem, porque o escopo vem da verificação.
--
-- SEM RLS, pela mesma razão. Toda tabela de negócio deste produto é isolada por
-- par organização+ambiente; esta não tem par a que pertencer. A ausência está
-- escrita aqui para que a próxima revisão a leia como decisão, e não como
-- esquecimento.

CREATE TABLE service_identity (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                text NOT NULL UNIQUE,
  subject_dn          text NOT NULL UNIQUE,
  fingerprint_sha256  text NOT NULL UNIQUE,
  status              text NOT NULL DEFAULT 'ativa'
                        CHECK (status IN ('ativa', 'revogada')),
  authorized_actions  text[] NOT NULL DEFAULT '{}',
  created_at          timestamptz NOT NULL DEFAULT now(),
  revoked_at          timestamptz,

  -- Revogada nunca volta, como credencial: quem está revogada tem o momento
  -- registrado, e quem está ativa não tem. O estado e a data não podem
  -- discordar — se discordassem, a trilha diria uma coisa e a tabela outra.
  CONSTRAINT service_identity_revogacao_coerente
    CHECK ((status = 'revogada') = (revoked_at IS NOT NULL))
);

COMMENT ON TABLE service_identity IS
  'Identidades de serviço da instalação (ADR-0010). Sem org_id e sem RLS por '
  'desenho: identidade de serviço não pertence a tenant, e o escopo de um evento '
  'vem da verificação, nunca do certificado. Escrita apenas por ato '
  'administrativo (papel dono); a aplicação só lê.';

COMMENT ON COLUMN service_identity.fingerprint_sha256 IS
  'Impressão do certificado corrente. Rotação de certificado ATUALIZA este '
  'campo pelo papel dono. É dado público — não é segredo (SR-008).';

-- Busca da verificação: a aplicação chega pelo subject DN do certificado
-- apresentado e confere impressão e estado. Índice parcial porque identidade
-- revogada não é consultada no caminho quente.
CREATE INDEX service_identity_ativa_idx
  ON service_identity (subject_dn) WHERE status = 'ativa';

-- Privilégio mínimo: a aplicação LÊ e nada mais.
--
-- Registrar, revogar e listar identidades é ato administrativo, por script
-- versionado sob o papel dono (T119), fora da interface — como o
-- provisionamento de organização do 1A.1. Um GRANT de escrita aqui permitiria
-- que a própria aplicação cadastrasse a identidade que ela mesma verifica, e a
-- verificação deixaria de significar alguma coisa.
REVOKE ALL ON service_identity FROM netops_app;
GRANT SELECT ON service_identity TO netops_app;
