-- Incremento 4.1 (B-005 / D2): sessão autenticada pode existir sem par org+ambiente.
-- Estado explícito "sem escopo" sem inventar tenant. RLS/rotas com escopo seguem
-- exigindo o par quando active_* estiver preenchido.

ALTER TABLE session
  ALTER COLUMN active_org_id DROP NOT NULL,
  ALTER COLUMN active_env_id DROP NOT NULL;

ALTER TABLE session
  DROP CONSTRAINT IF EXISTS session_escopo_par_coerente;

ALTER TABLE session
  ADD CONSTRAINT session_escopo_par_coerente CHECK (
    (active_org_id IS NULL AND active_env_id IS NULL)
    OR (active_org_id IS NOT NULL AND active_env_id IS NOT NULL)
  );
