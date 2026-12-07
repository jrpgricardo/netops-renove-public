-- 0073 · Parâmetros de caso Batfish (0063 motor lab).
-- Sem configuração bruta nem segredo.

ALTER TABLE batfish_validation
  ADD COLUMN IF NOT EXISTS case_params jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN batfish_validation.case_params IS
  'Parâmetros do caso (src/dst/interface). Sem config bruta nem segredo.';
