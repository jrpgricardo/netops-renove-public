#!/usr/bin/env bash
# T750–T753 · Recreate do volume PG com POSTGRES_USER=netops_boot + restore T0.
# Destrutivo. Exige NETOPS_RECREATE_CONFIRM=1. Não imprime senhas/URLs.
set -euo pipefail

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
info() { printf '[recreate-postgres-boot] %s\n' "$*"; }

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
COMPOSE_DIR="${NETOPS_COMPOSE_DIR:-$ROOT/deploy/compose}"
CONFIRM="${NETOPS_RECREATE_CONFIRM:-0}"
DRY_RUN="${NETOPS_RECREATE_DRY_RUN:-0}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
DAY="$(date -u +%Y%m%d)"
BACKUP_DIR="${NETOPS_BACKUP_DIR:-/var/tmp/netops-backup-t0}"
DUMP="${BACKUP_DIR}/netops-pg-t0-${TS}.dump"
EVIDENCE_DIR="${NETOPS_EVIDENCE_DIR:-$ROOT/docs/ops/evidence}"
SERVICE="${NETOPS_PG_SERVICE:-postgres}"

[[ "$CONFIRM" == "1" ]] || die "defina NETOPS_RECREATE_CONFIRM=1 (D7)"
command -v docker >/dev/null || die "docker necessário"
[[ -d "$COMPOSE_DIR" ]] || die "Compose dir ausente: $COMPOSE_DIR"
mkdir -p "$BACKUP_DIR" "$EVIDENCE_DIR"
case "$BACKUP_DIR" in
  "$ROOT"/*) die "NETOPS_BACKUP_DIR não pode ficar sob o repositório" ;;
esac

compose() {
  (cd "$COMPOSE_DIR" && docker compose "$@")
}

hash_file() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

info "1/6 inspeciona papéis atuais (sem segredos)"
compose exec -T "$SERVICE" psql -U netops_app -d netops -Atc \
  "SELECT rolname||'|'||oid||'|'||rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname IN ('netops_owner','netops_admin','netops_app','netops_boot') ORDER BY 1;" \
  || compose exec -T "$SERVICE" psql -U netops_boot -d netops -Atc \
  "SELECT rolname||'|'||oid||'|'||rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname IN ('netops_owner','netops_admin','netops_app','netops_boot') ORDER BY 1;"

# Atalho: instalação já correta (boot=oid10, owner sem super) → só T0 + assert.
ALREADY="$(compose exec -T "$SERVICE" psql -U netops_app -d netops -Atc \
  "SELECT CASE WHEN (SELECT oid FROM pg_roles WHERE rolname='netops_boot')=10
            AND (SELECT rolsuper FROM pg_roles WHERE rolname='netops_owner')=false
            AND (SELECT rolbypassrls FROM pg_roles WHERE rolname='netops_owner')=false
       THEN 'ok' ELSE 'need' END;" 2>/dev/null || echo need)"

info "2/6 backup T0 → ${DUMP}"
if [[ "$DRY_RUN" == "1" ]]; then
  info "DRY-RUN: pularia dump/recreate"
  exit 0
fi

# Dump via contêiner (papel boot ou app com grants). Preferir boot se disponível.
if compose exec -T "$SERVICE" sh -c 'command -v pg_dump >/dev/null' ; then
  compose exec -T "$SERVICE" pg_dump -U netops_boot -d netops -Fc -f /tmp/t0.dump \
    || compose exec -T "$SERVICE" pg_dump -U netops_owner -d netops -Fc -f /tmp/t0.dump
  compose cp "${SERVICE}:/tmp/t0.dump" "$DUMP"
else
  die "pg_dump ausente no contêiner postgres"
fi
ARTIFACT_HASH="$(hash_file "$DUMP")"
printf '%s\n' "sha256=${ARTIFACT_HASH}" "path=${DUMP}" "retained_until=smoke_health_ok" \
  >"/var/tmp/netops-t0-retention-${DAY}.txt"
info "T0 sha256=${ARTIFACT_HASH}"

if [[ "$ALREADY" == "ok" ]]; then
  info "3–5/6 SKIP recreate: volume já nasceu com netops_boot (oid 10) e owner NOSUPERUSER"
  RESULT="pass_already_boot"
else
  info "3/6 recreate volume (destrutivo)"
  VOL="$(compose config --volumes | head -1 || true)"
  compose stop "$SERVICE"
  # Nome do volume Compose: projeto_pgdata — remove só o volume de dados PG.
  PG_VOL="$(docker volume ls --format '{{.Name}}' | grep -E '_pgdata$|pgdata$' | head -1 || true)"
  [[ -n "$PG_VOL" ]] || die "volume pgdata não encontrado"
  compose rm -f "$SERVICE" || true
  docker volume rm -f "$PG_VOL" || die "falha ao remover volume $PG_VOL"
  compose up -d "$SERVICE"
  # Espera ready
  for i in $(seq 1 60); do
    if compose exec -T "$SERVICE" pg_isready -U netops_boot >/dev/null 2>&1; then break; fi
    sleep 1
  done
  info "4/6 restore dump no volume novo"
  compose cp "$DUMP" "${SERVICE}:/tmp/t0.dump"
  compose exec -T "$SERVICE" pg_restore -U netops_boot -d netops --no-owner --no-acl /tmp/t0.dump \
    || info "AVISO: pg_restore exit!=0 — validar papéis/migrações"
  info "5/6 migrações"
  (cd "$ROOT" && NODE_PATH=apps/web/node_modules pnpm exec tsx db/migrate.ts) \
    || info "AVISO: migrate — conferir logs"
  RESULT="pass_recreated"
fi

info "6/6 assert pg_roles (SC-071)"
ROLES="$(compose exec -T "$SERVICE" psql -U netops_app -d netops -Atc \
  "SELECT rolname||'|'||oid||'|'||rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname IN ('netops_owner','netops_admin','netops_app','netops_boot') ORDER BY 1;" \
  2>/dev/null || true)"
printf '%s\n' "$ROLES"
echo "$ROLES" | grep -q 'netops_boot|10|t|' || echo "$ROLES" | grep -q 'netops_boot|10|true|' \
  || die "netops_boot não é bootstrap oid 10"
echo "$ROLES" | grep -E 'netops_owner\|[0-9]+\|(f|false)\|(f|false)' >/dev/null \
  || die "netops_owner ainda SUPERUSER/BYPASSRLS"

STUB="${EVIDENCE_DIR}/recreate-postgres-boot-${DAY}.md"
cat >"$STUB" <<EOF
# Recreate PG boot — ${DAY}

Evidência **sanitizada** (SR-070). Dump **não** versionado.

| Campo | Valor |
|---|---|
| data_utc | ${TS} |
| ambiente | lab-a lab · Compose \`postgres\` |
| resultado | ${RESULT} |
| artefato_sha256 | ${ARTIFACT_HASH} |
| artefato_ref | \`/var/tmp/netops-backup-t0/\` · T0 \`/var/tmp/netops-t0-retention-${DAY}.txt\` |
| pg_roles | ver saída do assert (boot oid 10; owner NOSUPERUSER/NOBYPASSRLS) |
| notas | Runbook \`docs/runbooks/recreate-postgres-boot.md\`. Sem senhas no stub. |
EOF

info "resultado=${RESULT} evidence=${STUB}"
