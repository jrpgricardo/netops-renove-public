#!/usr/bin/env bash
# backup-logical.sh — Dump lógico PostgreSQL (T0 / B-004) + ponteiro OpenBao.
#
# Escopo W4: artefatos FORA do git. Nunca grava senha, token ou dump sob o
# repositório. OpenBao é documentado aqui; snapshot real fica no operador.
#
# Uso (VM Linux, a partir de deploy/compose/maintenance):
#   DATABASE_OWNER_URL='postgres://netops_owner@…/netops' ./backup-logical.sh
#   # aliases aceitos: OWNER_URL, DATABASE_ADMIN_URL (só se tiver privilégio de dump)
#
# Variáveis:
#   NETOPS_BACKUP_DIR   destino (default: /var/tmp/netops-backup-t0)
#   NETOPS_COMPOSE_DIR  dir do compose (default: .. relativo a este script)
#   NETOPS_PG_SERVICE   serviço compose postgres (default: postgres)
#   NETOPS_DRILL_DRY_RUN=1  valida e imprime plano; não escreve dump
#
# Saída sanitizada: caminho do artefato, sha256, tamanho, data — sem connection string.
set -euo pipefail

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
info() { printf '%s\n' "$*"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_DIR="${NETOPS_COMPOSE_DIR:-$(cd "${SCRIPT_DIR}/.." && pwd)}"
REPO_ROOT="$(cd "${COMPOSE_DIR}/../.." && pwd)"
BACKUP_DIR="${NETOPS_BACKUP_DIR:-/var/tmp/netops-backup-t0}"
PG_SERVICE="${NETOPS_PG_SERVICE:-postgres}"
DRY_RUN="${NETOPS_DRILL_DRY_RUN:-0}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"

# --- Recusar gravar dentro do repositório ------------------------------------
path_under_repo() {
  local target="$1"
  local resolved
  resolved="$(cd "$(dirname "$target")" 2>/dev/null && pwd)/$(basename "$target")" || return 1
  case "$resolved" in
    "${REPO_ROOT}"|"${REPO_ROOT}"/*) return 0 ;;
    *) return 1 ;;
  esac
}

refuse_repo_write() {
  local dest="$1"
  if path_under_repo "$dest"; then
    die "recusado: destino '$dest' está sob o repositório (${REPO_ROOT}).
       Defina NETOPS_BACKUP_DIR fora do git (ex.: /var/tmp/netops-backup-t0)."
  fi
  case "$dest" in
    */docs/*|*/deploy/*|*/apps/*|*/db/*|*/specs/*)
      die "recusado: destino parece caminho de repositório: $dest"
      ;;
  esac
}

resolve_db_url() {
  if [[ -n "${DATABASE_OWNER_URL:-}" ]]; then
    printf '%s' "$DATABASE_OWNER_URL"
  elif [[ -n "${OWNER_URL:-}" ]]; then
    printf '%s' "$OWNER_URL"
  elif [[ -n "${DATABASE_ADMIN_URL:-}" ]]; then
    printf '%s' "$DATABASE_ADMIN_URL"
  else
    return 1
  fi
}

sanitize_url_hint() {
  # Nunca imprime credencial: só host/db se parseável, senão "env-set".
  local u="$1"
  if [[ "$u" =~ @([^/]+)/([^?]+) ]]; then
    printf 'host=%s db=%s' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  else
    printf 'env-set'
  fi
}

refuse_repo_write "${BACKUP_DIR}/marker"

DUMP_NAME="netops-pg-${TS}.dump"
DUMP_PATH="${BACKUP_DIR}/${DUMP_NAME}"
SHA_PATH="${DUMP_PATH}.sha256"

info "=== backup-logical.sh (W4 / B-004) ==="
info "compose_dir=${COMPOSE_DIR}"
info "backup_dir=${BACKUP_DIR}"
info "artifact=${DUMP_NAME}"
info "dry_run=${DRY_RUN}"

DB_URL=""
if ! DB_URL="$(resolve_db_url)"; then
  die "defina DATABASE_OWNER_URL (ou OWNER_URL) no ambiente.
       Não passe a URL por argumento (histórico do shell).
       Papel preferido: netops_owner (dump completo do schema)."
fi
info "db_target=$(sanitize_url_hint "$DB_URL")"

# Plano OpenBao (documentação — sem executar export de segredos para o git)
info ""
info "--- OpenBao (operador; artefato FORA do git) ---"
info "1. Snapshot/raft ou 'bao operator raft snapshot save' no cofre de ORIGEM,"
info "   gravando em \${NETOPS_BACKUP_DIR}/openbao-\${TS}.snap (mesmo dir fora do repo)."
info "2. NÃO versionar o .snap; NÃO colar token/root em evidência."
info "3. Em modo -dev o snapshot pode ser limitado; preferir export operacional"
info "   documentado em RECOVERY.md (cofre separado do dump PG)."
info "4. Hash do snapshot: sha256sum do .snap → só o hex vai para a evidência."
info ""

if [[ "$DRY_RUN" == "1" ]]; then
  info "DRY-RUN: plano"
  info "  mkdir -p ${BACKUP_DIR}"
  info "  pg_dump --format=custom --no-owner --file=${DUMP_PATH}  # via URL env"
  info "  sha256sum ${DUMP_PATH} > ${SHA_PATH}"
  info "  (OpenBao: snapshot manual → ${BACKUP_DIR}/openbao-${TS}.snap)"
  info "DRY-RUN ok — nenhum volume/arquivo tocado."
  exit 0
fi

command -v pg_dump >/dev/null || die "pg_dump não encontrado (instale cliente PostgreSQL 16+)"
command -v sha256sum >/dev/null || command -v shasum >/dev/null || die "sha256sum/shasum não encontrado"

mkdir -p "$BACKUP_DIR"
refuse_repo_write "$DUMP_PATH"

# pg_dump via URL de ambiente (não ecoada)
PGPASSWORD="" pg_dump \
  --dbname="$DB_URL" \
  --format=custom \
  --no-owner \
  --file="$DUMP_PATH" \
  || die "pg_dump falhou"

if command -v sha256sum >/dev/null; then
  HASH="$(sha256sum "$DUMP_PATH" | awk '{print $1}')"
  printf '%s  %s\n' "$HASH" "$(basename "$DUMP_PATH")" >"$SHA_PATH"
else
  HASH="$(shasum -a 256 "$DUMP_PATH" | awk '{print $1}')"
  printf '%s  %s\n' "$HASH" "$(basename "$DUMP_PATH")" >"$SHA_PATH"
fi

SIZE="$(wc -c <"$DUMP_PATH" | tr -d ' ')"
info ""
info "=== evidência sanitizada (backup) ==="
info "date_utc=${TS}"
info "result=pass"
info "artifact_path=${DUMP_PATH}"
info "artifact_sha256=${HASH}"
info "artifact_bytes=${SIZE}"
info "openbao_note=snapshot_manual_mesmo_dir_fora_do_git"
info "OK — retenha T0; não faça commit deste diretório."
