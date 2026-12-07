#!/usr/bin/env bash
# restore-drill-standalone.sh — Drill B-004 sem Compose persistente.
#
# Sobe DOIS PostgreSQL efêmeros (docker run), gera dump no source, restaura no
# target, grava evidência sanitizada e remove só os recursos drill-*.
# NÃO toca volumes compose_pgdata / netops_pgdata / stack de validação.
#
# Uso (VM Linux):
#   NETOPS_DRILL_CONFIRM=1 ./restore-drill-standalone.sh
#   NETOPS_DRILL_DRY_RUN=1 ./restore-drill-standalone.sh
set -euo pipefail

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
info() { printf '%s\n' "$*"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
DRY_RUN="${NETOPS_DRILL_DRY_RUN:-0}"
CONFIRM="${NETOPS_DRILL_CONFIRM:-0}"
OPERATOR="${NETOPS_OPERATOR_PLACEHOLDER:-PENDENTE — Operador de Plataforma assina}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
DAY="$(date -u +%Y%m%d)"
PREFIX="netops-drill-pg-${TS}"
SRC="${PREFIX}-src"
DST="${PREFIX}-dst"
VOL_SRC="${PREFIX}-src-data"
VOL_DST="${PREFIX}-dst-data"
BACKUP_DIR="${NETOPS_BACKUP_DIR:-/var/tmp/netops-backup-t0}"
DUMP="${BACKUP_DIR}/netops-pg-drill-${TS}.dump"
EVIDENCE_GIT="${NETOPS_EVIDENCE_DIR:-${REPO_ROOT}/docs/ops/evidence}"
PG_IMAGE="${NETOPS_DRILL_PG_IMAGE:-postgres:16-alpine}"
# Senha efêmera só para containers drill (nunca commitada; não é secret de prod)
DRILL_PW="drill-$(openssl rand -hex 8 2>/dev/null || echo ephemeral$$)"

START_EPOCH="$(date +%s)"

hash_file() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

cleanup() {
  docker rm -f "$SRC" "$DST" >/dev/null 2>&1 || true
  docker volume rm -f "$VOL_SRC" "$VOL_DST" >/dev/null 2>&1 || true
}

# pg_isready aceita conexão antes do POSTGRES_DB existir — esperar SELECT real.
wait_pg_db() {
  local name="$1"
  local i
  for i in $(seq 1 60); do
    if docker exec "$name" psql -U drill -d netops_drill -Atc "select 1" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

info "=== restore-drill-standalone.sh (W4) ==="
info "prefix=${PREFIX}"
info "dump=${DUMP}"
info "dry_run=${DRY_RUN} confirm=${CONFIRM}"

if [[ "$DRY_RUN" == "1" ]]; then
  info "DRY-RUN: docker run ${PG_IMAGE} x2, pg_dump → restore, evidence stub, cleanup"
  info "DRY-RUN ok"
  exit 0
fi

[[ "$CONFIRM" == "1" ]] || die "defina NETOPS_DRILL_CONFIRM=1"

command -v docker >/dev/null || die "docker necessário"
mkdir -p "$BACKUP_DIR" "$EVIDENCE_GIT"
case "$BACKUP_DIR" in
  "${REPO_ROOT}"/*) die "NETOPS_BACKUP_DIR não pode ficar sob o repositório" ;;
esac

trap cleanup EXIT

info "subindo source efêmero…"
docker volume create "$VOL_SRC" >/dev/null
docker run -d --name "$SRC" \
  -e POSTGRES_PASSWORD="$DRILL_PW" \
  -e POSTGRES_USER=drill \
  -e POSTGRES_DB=netops_drill \
  -v "${VOL_SRC}:/var/lib/postgresql/data" \
  "$PG_IMAGE" >/dev/null

wait_pg_db "$SRC" || die "source postgres não ficou ready (netops_drill)"

docker exec -i "$SRC" psql -U drill -d netops_drill <<'SQL'
CREATE TABLE drill_marker (id int PRIMARY KEY, note text NOT NULL);
INSERT INTO drill_marker VALUES (1, 'w4-restore-drill');
SQL

info "pg_dump → ${DUMP}"
docker exec "$SRC" pg_dump -U drill -d netops_drill -Fc -f /tmp/drill.dump
docker cp "${SRC}:/tmp/drill.dump" "$DUMP"
ARTIFACT_HASH="$(hash_file "$DUMP")"
info "artifact_sha256=${ARTIFACT_HASH}"
# T0 retention marker (sanitized)
printf '%s\n' "sha256=${ARTIFACT_HASH}" "path=${DUMP}" "retained_until=W4_pass_plus_smoke" \
  >"/var/tmp/netops-t0-retention-${DAY}.txt"

# Derruba o source antes do target: VM homologada tem pouca RAM; dois PG
# simultâneos falharam com socket morto no meio do restore. Dump já está em /var/tmp.
info "encerrando source (libera RAM; dump já em ${DUMP})"
docker rm -f "$SRC" >/dev/null 2>&1 || true
docker volume rm -f "$VOL_SRC" >/dev/null 2>&1 || true

info "subindo target efêmero…"
docker volume create "$VOL_DST" >/dev/null
docker run -d --name "$DST" \
  -e POSTGRES_PASSWORD="$DRILL_PW" \
  -e POSTGRES_USER=drill \
  -e POSTGRES_DB=netops_drill \
  -v "${VOL_DST}:/var/lib/postgresql/data" \
  "$PG_IMAGE" >/dev/null

wait_pg_db "$DST" || die "target postgres não ficou ready (netops_drill)"

docker cp "$DUMP" "${DST}:/tmp/drill.dump"
# Alvo vazio: sem --clean (evita corrida com init). --no-owner/--no-acl: roles drill-only.
docker exec "$DST" pg_restore -U drill -d netops_drill --no-owner --no-acl /tmp/drill.dump \
  || info "AVISO: pg_restore exit !=0; validando dados…"

COUNT="$(docker exec "$DST" psql -U drill -d netops_drill -Atc "select count(*) from drill_marker where note='w4-restore-drill'")"
[[ "$COUNT" == "1" ]] || die "restore falhou: drill_marker count=${COUNT}"

# T784 · Enrichment OpenBao: hash sanitizado do storage file (sem ler segredos).
# Se o contêiner lab estiver no ar, hasheamos um arquivo estável do volume montado
# via docker (metadado); senão registramos ausência sem falhar o drill PG.
OPENBAO_NOTE="hash N/A — openbao container ausente; procedimento em RECOVERY.md"
BAO_NAME="$(docker ps --format '{{.Names}}' | grep -E 'openbao|bao' | head -1 || true)"
if [[ -n "$BAO_NAME" ]]; then
  # Hash da árvore de dirs do storage (não conteúdo): prova presença sem vazar valor.
  BAO_LIST="$(docker exec "$BAO_NAME" sh -c \
    'ls -1 /openbao 2>/dev/null | sort; echo ---; ls -1 /openbao/config 2>/dev/null | sort | head -20' \
    || true)"
  if [[ -n "$BAO_LIST" ]]; then
    BAO_HASH="$(printf '%s' "$BAO_LIST" | sha256sum 2>/dev/null | awk '{print $1}' || printf 'unavailable')"
    OPENBAO_NOTE="storage_tree_sha256=${BAO_HASH} (dirs; sem valores; T784)"
  else
    OPENBAO_NOTE="container=${BAO_NAME} storage_tree vazia; procedimento em RECOVERY.md"
  fi
fi

END_EPOCH="$(date +%s)"
DUR=$((END_EPOCH - START_EPOCH))
RESULT=pass

STUB="${EVIDENCE_GIT}/restore-drill-${DAY}.md"
cat >"$STUB" <<EOF
# Restore drill B-004 — ${DAY}

Evidência **sanitizada** (SR-070). Dump **não** versionado.

| Campo | Valor |
|---|---|
| data_utc | ${TS} |
| ambiente | clone efêmero standalone \`${PREFIX}\` · VM Linux \`10.0.2.10\` |
| duracao_s | ${DUR} |
| resultado | ${RESULT} |
| artefato_sha256 | ${ARTIFACT_HASH} |
| artefato_ref | \`/var/tmp/netops-backup-t0/\` (fora do git); T0 retido em \`/var/tmp/netops-t0-retention-${DAY}.txt\` |
| openbao | ${OPENBAO_NOTE} |
| operador | ${OPERATOR} |
| notas | Modo standalone (dois postgres efêmeros). Stack persistente **não** tocado. W5 bloqueado até assinatura. |

Assinatura Operador de Plataforma: ________________  Data: ________
EOF

info "resultado=${RESULT} duracao_s=${DUR}"
info "evidence_stub=${STUB}"
info "T0 retido (hash) em /var/tmp/netops-t0-retention-${DAY}.txt"
# cleanup via trap
