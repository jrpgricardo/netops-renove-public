-- T069 · Administração de organização (FR-001).
--
-- ESTE ARQUIVO NÃO É EXECUTADO PELA APLICAÇÃO. Roda sob `netops_owner`, o
-- papel administrativo, pela mesma razão do descarte por retenção: provisionar
-- e administrar um tenant é ato de PLATAFORMA, não operação de tenant.
--
-- Por que não existe rota HTTP para isto (decisão de 2026-08-27):
--
-- `organization` está sob RLS por `id = current_org()`. Criar a primeira
-- organização acontece antes de existir qualquer sessão — não há par ativo a
-- fixar, então a inserção pela aplicação seria recusada pelo WITH CHECK. As
-- alternativas eram acrescentar `org.create` à matriz com uma terceira função
-- SECURITY DEFINER, ou tirar a criação do caminho da aplicação. Escolheu-se a
-- segunda: cada função que contorna RLS é uma porta a mais para auditar, e
-- provisionamento de tenant não é operação corriqueira que justifique uma.
--
-- CONSEQUÊNCIA ACEITA: a ação `org.update` permanece declarada na matriz de
-- permissão sem rota que a exerça. Isso é o oposto do que a revisão normalmente
-- exige (ver ADR-0009: rota sem célula é rota morta) — aqui é célula sem rota,
-- deliberada. Está registrada em docs/backlog.md para reavaliação quando a
-- administração de organização voltar ao escopo de produto.
--
-- Uso — CRIAR (interativo, TTY): o segredo nunca entra em argv, env, heredoc
-- nem arquivo. O wrapper lê do terminal, gera Argon2id em memória e envia
-- só o hash ao psql por stdin, como netops_admin no socket do container:
--   ./db/maintenance/provision_demo_org.sh
--
-- Uso — CRIAR organização com o primeiro administrador (hash já gerado):
--   NÃO passe o hash em -v na linha de comando de um terminal compartilhado.
--   Prefira o wrapper acima. O -v abaixo permanece para automação que já
--   recebeu o hash por um descritor, nunca para digitação de senha:
--   psql "$OWNER_URL" \
--     -v acao=criar \
--     -v nome='Renove Tecnologia' -v slug=renove \
--     -v retencao=90 -v frescor=24 \
--     -v ambiente=producao \
--     -v admin_login='admin@renove.test' \
--     -v admin_hash='<hash argon2id>' \
--     -f db/maintenance/administer_organization.sql
--
-- Uso — ALTERAR políticas (o `slug` é imutável; o trigger recusa):
--   psql "$OWNER_URL" \
--     -v acao=alterar -v org_id='<uuid>' \
--     -v nome='Renove Tecnologia S.A.' -v retencao=365 -v frescor=12 \
--     -f db/maintenance/administer_organization.sql
--
-- O hash do administrador é gerado FORA daqui, pela aplicação
-- (`hashPassword`), e passado pronto: este script nunca vê segredo em claro, e
-- o `psql` não registra em histórico o que não recebeu.

\set ON_ERROR_STOP on

-- CORREÇÃO DE 2026-08-28. Este script NUNCA FUNCIONOU: `psql` não interpola
-- `:'variavel'` dentro de `DO $$ ... $$`, porque o corpo é dollar-quoted e
-- chega literal ao servidor. A primeira execução real falhava em
-- `IF :'acao' = 'criar' THEN` com "syntax error at or near :".
--
-- O defeito atravessou o 1A.1 inteiro porque nada o executava: o quickstart
-- manda rodá-lo como passo de instalação, e nenhum teste chamava o caminho.
-- Descoberto ao escrever o script equivalente de T119, que caiu no mesmo lugar.
--
-- Os parâmetros passam agora por TABELA TEMPORÁRIA, criada fora do bloco, onde
-- o psql interpola normalmente. O bloco lê valores de uma tabela como leria de
-- qualquer outra.
--
-- OS VALORES VÃO CRUS, sem aspas manuais: `:'variavel'` faz o psql citar e
-- escapar, o que também é a defesa correta contra injeção.

BEGIN;

SET LOCAL row_security = off;

CREATE TEMP TABLE _param ON COMMIT DROP AS
SELECT :'acao'::text        AS acao,
       :'nome'::text        AS nome,
       :'slug'::text        AS slug,
       :retencao::integer   AS retencao,
       :frescor::integer    AS frescor,
       :'ambiente'::text    AS ambiente,
       :'admin_login'::text AS admin_login,
       :'admin_hash'::text  AS admin_hash,
       :'org_id'::text      AS org_id;

-- FR-001: criar organização já com um ambiente e um administrador. Uma
-- organização sem ambiente viola FR-002, e uma sem administrador não tem quem
-- a administre — provisionar as três coisas juntas é a única combinação que
-- não deixa estado inválido no meio do caminho.
DO $$
DECLARE
  p     record;
  v_org uuid;
  v_env uuid;
  v_user uuid;
BEGIN
  SELECT * INTO p FROM _param;

  IF p.acao = 'criar' THEN
    INSERT INTO organization (name, slug, retention_days, freshness_limit_hours)
    VALUES (p.nome, p.slug, p.retencao, p.frescor)
    RETURNING id INTO v_org;

    INSERT INTO environment (org_id, name, slug, kind)
    VALUES (v_org, p.ambiente, p.ambiente, 'producao')
    RETURNING id INTO v_env;

    INSERT INTO app_user (login, password_hash)
    VALUES (p.admin_login, p.admin_hash)
    RETURNING id INTO v_user;

    INSERT INTO user_membership (org_id, environment_id, user_id, role)
    VALUES (v_org, v_env, v_user, 'admin_plataforma');

    -- O provisionamento entra na trilha da própria organização criada. Sem
    -- ator: quem executou é um operador de plataforma fora da aplicação, e o
    -- campo `actor_id` referencia `app_user`, que não o contém.
    INSERT INTO audit_log
      (org_id, environment_id, actor_id, action, target_type, target_id,
       outcome, params_masked, correlation_id, retention_until)
    VALUES
      (v_org, v_env, NULL, 'org.update', 'organization', v_org::text, 'sucesso',
       jsonb_build_object(
         'org_id', v_org,
         'field', 'provisionamento',
         'from', NULL,
         'to', p.slug),
       gen_random_uuid()::text,
       now() + make_interval(days => p.retencao));

    RAISE NOTICE 'organização % criada com ambiente % e administrador %',
      v_org, v_env, v_user;

  ELSIF p.acao = 'alterar' THEN
    -- O `slug` NÃO entra no UPDATE: ele compõe o caminho no cofre, e o
    -- trigger `organization_slug_immutable` recusaria a alteração de qualquer
    -- forma. Omiti-lo aqui torna a intenção explícita em vez de deixar a
    -- descoberta para a mensagem de erro.
    UPDATE organization
       SET name = p.nome,
           retention_days = p.retencao,
           freshness_limit_hours = p.frescor,
           updated_at = now()
     WHERE id = p.org_id::uuid
    RETURNING id INTO v_org;

    IF v_org IS NULL THEN
      RAISE EXCEPTION 'organização % não existe', p.org_id;
    END IF;

    SELECT id INTO v_env FROM environment
     WHERE org_id = v_org AND status = 'ativo'
     ORDER BY created_at LIMIT 1;

    INSERT INTO audit_log
      (org_id, environment_id, actor_id, action, target_type, target_id,
       outcome, params_masked, correlation_id, retention_until)
    VALUES
      (v_org, v_env, NULL, 'org.update', 'organization', v_org::text, 'sucesso',
       jsonb_build_object(
         'org_id', v_org,
         'field', 'politicas',
         'from', NULL,
         'to', format('retencao=%s frescor=%s', p.retencao, p.frescor)),
       gen_random_uuid()::text,
       now() + make_interval(days => p.retencao));

    RAISE NOTICE 'organização % atualizada', v_org;

  ELSE
    RAISE EXCEPTION 'acao deve ser "criar" ou "alterar", recebido: %', p.acao;
  END IF;
END $$;

COMMIT;
