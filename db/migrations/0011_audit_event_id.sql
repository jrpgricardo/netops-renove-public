-- Incremento 1A.2 · Identidade e integridade do evento externo (FR-021, ADR-0013).
--
-- Sustenta duas coisas que a trilha precisa saber distinguir: REENVIO do mesmo
-- evento, que deve ser aceito como duplicata, e CONFLITO — mesmo identificador
-- com conteúdo diferente —, que não é reenvio, é colisão ou adulteração.
--
-- Sem essa distinção, o índice único sozinho rejeitaria a segunda gravação e a
-- ingestão a reportaria como duplicata: o worker leria "recebi, já tinha" e
-- removeria da fila um evento que nunca foi gravado. A trilha perderia o
-- registro, e ninguém saberia — o pior desfecho para uma trilha que existe para
-- não perder nada.
--
-- OS TRÊS CAMPOS SÃO NULOS PARA EVENTOS DA APLICAÇÃO. Eles nascem dentro da
-- transação da operação que registram (FR-047): não há reenvio, e portanto não
-- há conflito possível. Só evento originado no worker os carrega.

ALTER TABLE audit_log
  ADD COLUMN event_id               text,
  ADD COLUMN payload_hash           text,
  ADD COLUMN payload_schema_version text;

COMMENT ON COLUMN audit_log.event_id IS
  'UUID v7 gerado pelo WORKER no momento em que o evento OCORRE, não no do '
  'envio — gerar no envio faria cada tentativa produzir um id novo e a '
  'deduplicação nunca funcionaria. Nulo para eventos da aplicação (ADR-0013).';

COMMENT ON COLUMN audit_log.payload_hash IS
  'SHA-256 em hexadecimal minúsculo da forma canônica do evento, calculado '
  'sobre o que SERIA GRAVADO — depois da lista de permissão por ação — e com '
  'event_id excluído. É ele que é comparado, não o objeto: comparar objetos '
  'exigiria ler a linha de volta e reconstruí-la.';

COMMENT ON COLUMN audit_log.payload_schema_version IS
  'Versão da forma canônica sob a qual o hash foi calculado. Hashes de versões '
  'diferentes NÃO são comparáveis: durante uma atualização os dois lados rodam '
  'versões distintas por algum tempo, e tratá-los como diferentes produziria '
  'conflito falso em massa.';

-- Os três andam juntos. Meio preenchido é estado que ADR-0013 não prevê e que a
-- comparação de hash não saberia tratar: um evento com event_id e sem hash
-- passaria por reenvio sem que nada pudesse confirmar que é o mesmo evento.
ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_origem_externa_coerente
  CHECK (
    (event_id IS NULL AND payload_hash IS NULL AND payload_schema_version IS NULL)
    OR
    (event_id IS NOT NULL AND payload_hash IS NOT NULL AND payload_schema_version IS NOT NULL)
  );

-- Índice PARCIAL e único. Parcial porque a maioria esmagadora das linhas vem da
-- aplicação e tem event_id nulo — indexar todas custaria sem servir a ninguém.
-- Único porque é ele que torna o reenvio inócuo: a segunda gravação do mesmo
-- identificador não passa.
--
-- UUID v7 e não v4: ordenável por tempo, então as inserções ficam na cauda do
-- índice em vez de espalhadas por ele.
CREATE UNIQUE INDEX audit_log_event_id_uk
  ON audit_log (event_id) WHERE event_id IS NOT NULL;

-- A postura somente-adição do 1A.1 permanece intacta: ADD COLUMN não altera
-- privilégios, e este bloco existe para que a próxima leitura desta migração
-- não precise conferir em outro arquivo. UPDATE e DELETE continuam ausentes
-- para o papel da aplicação (FR-014, SR-004).
REVOKE UPDATE, DELETE ON audit_log FROM netops_app;
