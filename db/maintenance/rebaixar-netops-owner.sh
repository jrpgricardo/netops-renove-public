#!/usr/bin/env bash
# B-017 · Rebaixa netops_owner (NOSUPERUSER/NOBYPASSRLS) com backup prévio.
# Idempotente. Não apaga dados. Se netops_owner for bootstrap (oid 10), cria
# papéis de aplicação corretos e documenta que o bootstrap permanece no
# catálogo mas nenhum serviço o usa.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="${NETOPS_OWNER_REBAIXO_BACKUP_DIR:-/var/tmp/netops-owner-rebaixo}"
mkdir -p "$BACKUP_DIR"

DATABASE_URL="${DATABASE_URL:?defina DATABASE_URL (papel com privilégio para ALTER ROLE / pg_dump)}"
APP_DB="${APP_DB:-netops}"

log() { printf '[rebaixar-netops-owner] %s\n' "$*"; }

log "1/4 backup lógico → ${BACKUP_DIR}/netops-${STAMP}.dump"
pg_dump "$DATABASE_URL" --format=custom --file="${BACKUP_DIR}/netops-${STAMP}.dump"
log "backup ok ($(du -h "${BACKUP_DIR}/netops-${STAMP}.dump" | awk '{print $1}'))"

log "2/4 inspeciona papéis"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
SELECT rolname, oid, rolsuper, rolbypassrls
  FROM pg_roles
 WHERE rolname IN ('netops_owner','netops_admin','netops_app','netops_boot')
 ORDER BY rolname;
SQL

log "3/4 aplica rebaixo idempotente"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  owner_oid oid;
  owner_super boolean;
BEGIN
  SELECT oid, rolsuper INTO owner_oid, owner_super
    FROM pg_roles WHERE rolname = 'netops_owner';

  IF NOT FOUND THEN
    RAISE NOTICE 'netops_owner ausente — nada a rebaixar';
    RETURN;
  END IF;

  -- Garante papéis auxiliares (sem senha aqui — Compose/.env define).
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'netops_admin') THEN
    CREATE ROLE netops_admin LOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'netops_app') THEN
    CREATE ROLE netops_app LOGIN NOINHERIT;
  END IF;

  ALTER ROLE netops_admin NOSUPERUSER BYPASSRLS;
  ALTER ROLE netops_app NOSUPERUSER NOBYPASSRLS;

  IF owner_oid = 10 THEN
    RAISE NOTICE
      'netops_owner é bootstrap do cluster (oid 10): PostgreSQL recusa NOSUPERUSER. '
      'Serviços usam netops_app/netops_admin. Bootstrap permanece só para initdb.';
  ELSE
    ALTER ROLE netops_owner NOSUPERUSER NOBYPASSRLS;
    RAISE NOTICE 'netops_owner rebaixado: NOSUPERUSER NOBYPASSRLS';
  END IF;
END $$;
SQL

log "4/4 verificação"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
SELECT rolname, oid, rolsuper, rolbypassrls
  FROM pg_roles
 WHERE rolname IN ('netops_owner','netops_admin','netops_app','netops_boot')
 ORDER BY rolname;
SQL

log "concluído. backup em ${BACKUP_DIR}/netops-${STAMP}.dump"
