-- Redefinição administrativa interativa de senha de app_user (manutenção).
--
-- NÃO é rota da aplicação. Roda sob netops_admin no socket do container
-- postgres. O segredo em claro NUNCA chega aqui — só o hash Argon2id,
-- injetado pelo wrapper via stdin (\gset), como em administer_organization.sql.
--
-- Efeitos (transação única):
--   1. UPDATE password_hash do login alvo (somente esse usuário)
--   2. failed_attempts = 0, locked_until = NULL
--   3. revoga sessões ativas desse user_id
--   4. auditoria sem hash/senha (params: login + field + sessions_revoked)
--
-- Não cria org/ambiente/usuário. Não toca OpenBao nem credenciais de dispositivo.
-- Alvo fixo: apenas admin@renove.test (recusa qualquer outro login, mesmo via -v).
--
-- Uso (pelo wrapper): ./db/maintenance/reset_user_password.sh

\set ON_ERROR_STOP on

BEGIN;

SET LOCAL row_security = off;

CREATE TEMP TABLE _param ON COMMIT DROP AS
SELECT :'admin_login'::text AS admin_login,
       :'admin_hash'::text  AS admin_hash;

DO $$
DECLARE
  p              record;
  v_user         uuid;
  v_org          uuid;
  v_env          uuid;
  v_revoked      integer;
  v_status       text;
  c_alvo         constant text := 'admin@renove.test';
BEGIN
  SELECT * INTO p FROM _param;

  IF lower(trim(coalesce(p.admin_login, ''))) <> c_alvo THEN
    RAISE EXCEPTION 'login fora do alvo autorizado desta manutenção';
  END IF;
  IF p.admin_hash IS NULL OR p.admin_hash !~ '^\$argon2id\$' THEN
    RAISE EXCEPTION 'admin_hash inválido (esperado Argon2id)';
  END IF;

  SELECT id, status INTO v_user, v_status
    FROM app_user
   WHERE login = c_alvo
   FOR UPDATE;

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'usuário alvo inexistente';
  END IF;
  IF v_status <> 'ativo' THEN
    RAISE EXCEPTION 'usuário alvo não está ativo';
  END IF;

  SELECT m.org_id, m.environment_id
    INTO v_org, v_env
    FROM user_membership m
   WHERE m.user_id = v_user
   ORDER BY m.created_at
   LIMIT 1;

  IF v_org IS NULL OR v_env IS NULL THEN
    RAISE EXCEPTION 'usuário sem membership — recusado (não recria escopo)';
  END IF;

  UPDATE app_user
     SET password_hash = p.admin_hash,
         failed_attempts = 0,
         locked_until = NULL
   WHERE id = v_user
     AND login = c_alvo;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'atualização recusada (alvo divergente)';
  END IF;

  UPDATE session
     SET revoked_at = now()
   WHERE user_id = v_user
     AND revoked_at IS NULL;
  GET DIAGNOSTICS v_revoked = ROW_COUNT;

  -- Auditoria: login + field + contagem — nunca hash nem segredo.
  INSERT INTO audit_log
    (org_id, environment_id, actor_id, action, target_type, target_id,
     outcome, params_masked, correlation_id, retention_until)
  VALUES
    (v_org, v_env, NULL, 'org.update', 'app_user', v_user::text, 'sucesso',
     jsonb_build_object(
       'field', 'admin_password_reset_maintenance',
       'login', c_alvo,
       'sessions_revoked', v_revoked),
     gen_random_uuid()::text,
     now() + interval '90 days');

  RAISE NOTICE 'senha redefinida para login alvo; sessões revogadas=%', v_revoked;
END $$;

COMMIT;
