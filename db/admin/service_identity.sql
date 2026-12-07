-- T119 · Administração de identidades de serviço (FR-033, ADR-0010).
--
-- ESTE ARQUIVO NÃO É EXECUTADO PELA APLICAÇÃO. Roda sob `netops_owner`, pela
-- mesma razão do provisionamento de organização e do descarte por retenção:
-- registrar quem pode atravessar a fronteira é ato de PLATAFORMA.
--
-- Por que não existe rota HTTP para isto: a aplicação tem apenas SELECT em
-- `service_identity` (migração 0009). Se ela pudesse inserir, poderia cadastrar
-- a identidade que ela mesma verifica — e a verificação deixaria de significar
-- alguma coisa. A ausência de escrita é a garantia, não um detalhe de permissão.
--
-- EMITIR O CERTIFICADO NÃO BASTA. Sem linha aqui, a fronteira recusa tudo —
-- corretamente, e sem que ninguém entenda por quê. Este script é o segundo ato,
-- e o runbook o trata como passo de instalação.
--
-- O QUE ESTE SCRIPT NUNCA VÊ: chave privada, certificado completo, token ou
-- senha. Ele recebe apenas o `subject_dn` e a impressão SHA-256 — ambos DADOS
-- PÚBLICOS, extraídos do certificado pelo operador com `openssl`, fora daqui.
-- O `psql` não registra em histórico o que não recebeu.
--
-- OS VALORES VÃO CRUS, sem aspas manuais: `:'variavel'` faz o psql citar e
-- escapar. Passar já entre aspas duplicaria o quoting — foi o segundo defeito
-- encontrado ao executar este script de verdade pela primeira vez.
--
-- Uso — REGISTRAR:
--   psql "$OWNER_URL" \
--     -v acao=registrar \
--     -v nome=worker-1 \
--     -v subject_dn='CN=worker,O=NetOps,OU=Servico' \
--     -v fingerprint='AA:BB:...' \
--     -v acoes='{preflight.run,audit.ingest}' \
--     -f db/admin/service_identity.sql
--
-- Uso — ROTACIONAR o certificado (a identidade permanece, a impressão muda):
--   psql "$OWNER_URL" -v acao="'rotacionar'" -v nome=worker-1 \
--     -v fingerprint='CC:DD:...' -f db/admin/service_identity.sql
--
-- Uso — REVOGAR (irreversível):
--   psql "$OWNER_URL" -v acao="'revogar'" -v nome=worker-1 \
--     -f db/admin/service_identity.sql
--
-- Uso — LISTAR:
--   psql "$OWNER_URL" -v acao=listar -f db/admin/service_identity.sql

\set ON_ERROR_STOP on

BEGIN;

-- OS PARÂMETROS ENTRAM POR TABELA TEMPORÁRIA, e não direto no bloco abaixo.
--
-- `psql` NÃO interpola `:'variavel'` dentro de `DO $$ ... $$`: o corpo é uma
-- string com dollar-quoting, e o que está lá dentro chega ao servidor literal.
-- A primeira versão deste script fazia isso e falhava com "syntax error at or
-- near :" na primeira execução real — o teste de integração não pegou porque
-- substituía as variáveis por conta própria, provando o substituto e não o
-- script.
--
-- Interpolando aqui, fora do bloco, o psql resolve tudo antes de enviar, e o
-- bloco lê valores de uma tabela como leria de qualquer outra.
CREATE TEMP TABLE _param ON COMMIT DROP AS
SELECT :'acao'::text        AS acao,
       :'nome'::text        AS nome,
       :'subject_dn'::text  AS subject_dn,
       :'fingerprint'::text AS fingerprint,
       :'acoes'::text       AS acoes;

DO $$
DECLARE
  p              record;
  v_id           uuid;
  v_status_atual text;
BEGIN
  SELECT * INTO p FROM _param;

  -- ------------------------------------------------------------ registrar
  IF p.acao = 'registrar' THEN
    INSERT INTO service_identity (name, subject_dn, fingerprint_sha256, authorized_actions)
    VALUES (p.nome, p.subject_dn, p.fingerprint, p.acoes::text[])
    RETURNING id INTO v_id;

    -- O ato entra na trilha em ESCOPO DE SISTEMA: identidade de serviço não
    -- pertence a tenant, então não há par a que atribuir o evento. org_id e
    -- environment_id nulos significam sistema, não escopo desconhecido.
    INSERT INTO audit_log (action, outcome, params_masked, correlation_id, retention_until)
    VALUES (
      'service_identity.registered', 'sucesso',
      jsonb_build_object('name', p.nome, 'subject_dn', p.subject_dn,
                         'fingerprint_sha256', p.fingerprint,
                         'authorized_actions', p.acoes),
      gen_random_uuid()::text,
      'infinity'   -- ato de plataforma não é descartável por retenção de tenant
    );
    RAISE NOTICE 'identidade % registrada (%)', p.nome, v_id;

  -- ------------------------------------------------------------ rotacionar
  ELSIF p.acao = 'rotacionar' THEN
    SELECT id, status INTO v_id, v_status_atual
      FROM service_identity WHERE name = p.nome;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'identidade_inexistente'
        USING DETAIL = 'nenhuma identidade de serviço com esse nome';
    END IF;
    -- Rotacionar identidade revogada seria ressuscitá-la por uma porta lateral.
    IF v_status_atual = 'revogada' THEN
      RAISE EXCEPTION 'identidade_revogada'
        USING DETAIL = 'revogação é irreversível; registre uma identidade nova';
    END IF;

    UPDATE service_identity SET fingerprint_sha256 = p.fingerprint WHERE id = v_id;

    INSERT INTO audit_log (action, outcome, params_masked, correlation_id, retention_until)
    VALUES (
      'service_identity.rotated', 'sucesso',
      jsonb_build_object('name', p.nome, 'fingerprint_sha256', p.fingerprint),
      gen_random_uuid()::text, 'infinity'
    );
    RAISE NOTICE 'certificado da identidade % rotacionado', p.nome;

  -- ------------------------------------------------------------ revogar
  ELSIF p.acao = 'revogar' THEN
    SELECT id, status INTO v_id, v_status_atual
      FROM service_identity WHERE name = p.nome;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'identidade_inexistente'
        USING DETAIL = 'nenhuma identidade de serviço com esse nome';
    END IF;
    -- Revogar duas vezes não é erro de operação, mas não pode reescrever a data
    -- da primeira: o momento da revogação é o que a trilha registrou.
    IF v_status_atual = 'revogada' THEN
      RAISE NOTICE 'identidade % já estava revogada; nada a fazer', p.nome;
    ELSE
      UPDATE service_identity
         SET status = 'revogada', revoked_at = now()
       WHERE id = v_id;

      INSERT INTO audit_log (action, outcome, params_masked, correlation_id, retention_until)
      VALUES (
        'service_identity.revoked', 'sucesso',
        jsonb_build_object('name', p.nome),
        gen_random_uuid()::text, 'infinity'
      );
      RAISE NOTICE 'identidade % REVOGADA — irreversível', p.nome;
    END IF;

  ELSIF p.acao = 'listar' THEN
    NULL;  -- a listagem sai do SELECT abaixo, fora do bloco

  ELSE
    RAISE EXCEPTION 'acao_desconhecida'
      USING DETAIL = 'use registrar, rotacionar, revogar ou listar';
  END IF;
END $$;

-- Listagem. Nunca devolve chave, certificado ou qualquer material sensível: o
-- que aparece é o que já é público no certificado apresentado, mais o estado.
SELECT name,
       subject_dn,
       fingerprint_sha256,
       status,
       authorized_actions,
       created_at,
       revoked_at
  FROM service_identity
 ORDER BY status, name;

COMMIT;
