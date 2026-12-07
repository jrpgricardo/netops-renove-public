-- T009 · Schema base do Incremento 1A.1 (FR-001, FR-002, FR-003).
--
-- Dois papéis, com poderes deliberadamente diferentes:
--   netops_owner  migração e processo administrativo de descarte (FR-016)
--   netops_app    caminho da aplicação; SEM BYPASSRLS, SEM UPDATE/DELETE na trilha
-- A separação é o que faz o isolamento e a imutabilidade serem propriedades do
-- banco, e não disciplina de quem escreve consulta.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'netops_app') THEN
    CREATE ROLE netops_app LOGIN PASSWORD 'app';
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE organization (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  -- FR-002: slug é IMUTÁVEL após a criação porque compõe o caminho no cofre.
  -- O trigger abaixo garante; o nome exibido continua editável.
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  retention_days       integer NOT NULL DEFAULT 90 CHECK (retention_days > 0),
  freshness_limit_hours integer NOT NULL DEFAULT 24 CHECK (freshness_limit_hours > 0),
  status      text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','suspensa')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE environment (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id   uuid NOT NULL REFERENCES organization(id),
  name     text NOT NULL,
  slug     text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  kind     text NOT NULL DEFAULT 'outro'
             CHECK (kind IN ('producao','homologacao','laboratorio','outro')),
  status   text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','arquivado')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug),
  UNIQUE (org_id, name)
);

CREATE TABLE operational_unit (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id   uuid NOT NULL REFERENCES organization(id),
  name     text NOT NULL,
  status   text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','arquivada')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, name)
);

-- Único registro sem org_id: um usuário pode pertencer a mais de uma
-- organização, e o vínculo mora em user_membership.
CREATE TABLE app_user (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login          text NOT NULL UNIQUE,
  -- Argon2id. SR-012: não existe caminho de leitura; só redefinição.
  password_hash  text NOT NULL,
  status         text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','desativado')),
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- FR-008: perfil por PAR organização e ambiente. O mesmo usuário pode ser
-- engenheiro no laboratório e leitor em produção.
CREATE TABLE user_membership (
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  user_id        uuid NOT NULL REFERENCES app_user(id),
  role           text NOT NULL CHECK (role IN
                   ('admin_plataforma','gestor','engenheiro','analista_noc','leitor')),
  unit_restriction uuid[] NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, environment_id, user_id)
);

-- FR-049: a sessão guarda APENAS identidade e escopo ativo. Perfil e estado da
-- organização são resolvidos do banco a cada requisição — nada derivado aqui,
-- nada a invalidar quando o perfil muda.
CREATE TABLE session (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES app_user(id),
  active_org_id  uuid NOT NULL REFERENCES organization(id),
  active_env_id  uuid NOT NULL REFERENCES environment(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz
);
CREATE INDEX session_user_active ON session(user_id) WHERE revoked_at IS NULL;

CREATE TABLE credential (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  operational_unit_id uuid REFERENCES operational_unit(id),
  alias          text NOT NULL,
  auth_method    text NOT NULL CHECK (auth_method IN ('ssh_password','ssh_key','api_token')),
  -- Apenas referência. O valor vive no cofre e não tem caminho de leitura
  -- a partir daqui (FR-023, SR-008).
  vault_path     text NOT NULL,
  vault_version  integer NOT NULL DEFAULT 1 CHECK (vault_version > 0),
  owner_user_id  uuid NOT NULL REFERENCES app_user(id),
  status         text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','revogada')),
  rotated_at     timestamptz,
  revoked_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment_id, alias)
);

-- FR-002: slug imutável. Sem isto, renomear a organização quebraria o caminho
-- de toda credencial já provisionada no cofre.
CREATE OR REPLACE FUNCTION forbid_slug_change() RETURNS trigger AS $$
BEGIN
  IF NEW.slug IS DISTINCT FROM OLD.slug THEN
    RAISE EXCEPTION 'slug é imutável após a criação (FR-002): compõe o caminho no cofre';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER organization_slug_immutable BEFORE UPDATE ON organization
  FOR EACH ROW EXECUTE FUNCTION forbid_slug_change();
CREATE TRIGGER environment_slug_immutable BEFORE UPDATE ON environment
  FOR EACH ROW EXECUTE FUNCTION forbid_slug_change();

GRANT SELECT, INSERT, UPDATE, DELETE ON organization, environment, operational_unit,
  app_user, user_membership, session, credential TO netops_app;
