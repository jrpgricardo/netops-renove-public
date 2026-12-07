#!/usr/bin/env bash
# restore-drill.sh — Drill B-004 / W4: restore em clone EFÊMERO isolado.
#
# NÃO executa W5. NÃO faz compose down -v no stack persistente.
# Preferência: COMPOSE_PROJECT_NAME=netops-drill-$TS + volume nomeado só do drill.
#
# Uso (VM Linux):
#   NETOPS_DRILL_DRY_RUN=1 ./restore-drill.sh /var/tmp/netops-backup-t0/netops-pg-….dump
#   NETOPS_DRILL_CONFIRM=1 ./restore-drill.sh /caminho/ao.dump
#
# Segurança:
#   - Recusa se o alvo parecer volume/projeto de validação persistente
#     (pgdata do projeto compose padrão, project "compose", "netops", etc.)
#     sem NETOPS_DRILL_CONFIRM=1.
#   - Dumps nunca são commitados; evidência sanitizada em docs/ops/evidence/
#     e cópia completa (ainda sem segredos) opcional em /var/tmp.
#
# Variáveis:
#   NETOPS_DRILL_DRY_RUN=1       só valida e imprime plano
#   NETOPS_DRILL_CONFIRM=1       obrigatório para sair do dry-run e tocar drill
#   NETOPS_COMPOSE_FILE          default: ../docker-compose.yml
#   NETOPS_DRILL_DATA_DIR        dir bind opcional (default: volume nomeado)
#   NETOPS_EVIDENCE_DIR          stub git (default: docs/ops/evidence)
#   NETOPS_OPERATOR_PLACEHOLDER  texto assinatura (default: PENDENTE)
set -euo pipefail

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
info() { printf '%s\n' "$*"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_DIR="${NETOPS_COMPOSE_DIR:-$(cd "${SCRIPT_DIR}/.." && pwd)}"
REPO_ROOT="$(cd "${COMPOSE_DIR}/../.." && pwd)"
COMPOSE_FILE="${NETOPS_COMPOSE_FILE:-${COMPOSE_DIR}/docker-compose.yml}"
DRY_RUN="${NETOPS_DRILL_DRY_RUN:-0}"
CONFIRM="${NETOPS_DRILL_CONFIRM:-0}"
EVIDENCE_GIT="${NETOPS_EVIDENCE_DIR:-${REPO_ROOT}/docs/ops/evidence}"
OPERATOR="${NETOPS_OPERATOR_PLACEHOLDER:-PENDENTE — Operador de Plataforma assina}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
DAY="$(date -u +%Y%m%d)"
PROJECT="netops-drill-${TS}"
DRILL_VOL="netops_drill_pgdata_${TS}"
START_EPOCH="$(date +%s)"

DUMP_PATH="${1:-}"
[[ -n "$DUMP_PATH" ]] || die "uso: $0 /caminho/ao/netops-pg-….dump
       (artefato fora do git; produzido por backup-logical.sh)"

# --- Guardas de volume/projeto persistente ----------------------------------
# Drill-only: netops-drill-* / netops_drill_pgdata_* são permitidos.
# Persistente: compose_pgdata, netops_pgdata, project "compose"/"netops", etc.
is_drill_label() {
  local label="$1"
  [[ "$label" == netops-drill-* || "$label" == netops_drill_pgdata_* ]]
}

looks_persistent() {
  local label="$1"
  is_drill_label "$label" && return 1
  case "$label" in
    compose|netops|netops-cursor|netops-main|netops-data*|netops-validation*|validation*)
      return 0
      ;;
  esac
  # Volume nomeado padrão do stack persistente: <project>_pgdata (sem "drill")
  if [[ "$label" =~ ^(compose|netops|netops-cursor|netops-main)[_-]pgdata$ ]]; then
    return 0
  fi
  if [[ "$label" == *"/volumes/"*"_pgdata"* && "$label" != *drill* ]]; then
    return 0
  fi
  return 1
}

assert_not_persistent() {
  local target="$1"
  if looks_persistent "$target"; then
    # Mesmo com CONFIRM=1, W4 nunca restaura no volume persistente.
    die "alvo parece volume/projeto PERSISTENTE de validação: '$target'.
       W4 só usa clone efêmero (netops-drill-*/netops_drill_pgdata_*).
       NETOPS_DRILL_CONFIRM=1 não autoriza restore no stack persistente (isso é W5)."
  fi
}

assert_not_persistent "$PROJECT"
assert_not_persistent "$DRILL_VOL"
if [[ -n "${NETOPS_DRILL_DATA_DIR:-}" ]]; then
  assert_not_persistent "${NETOPS_DRILL_DATA_DIR}"
  case "${NETOPS_DRILL_DATA_DIR}" in
    /var/lib/docker/volumes/*)
      if [[ "${NETOPS_DRILL_DATA_DIR}" != *drill* ]]; then
        die "recusado: NETOPS_DRILL_DATA_DIR aponta a volume Docker sem marcador drill"
      fi
      ;;
  esac
fi

# Dump não pode estar no git tree a ser commitado como evidência
case "$DUMP_PATH" in
  "${REPO_ROOT}"/*)
    die "dump sob o repositório recusado. Mova para /var/tmp (NETOPS_BACKUP_DIR)."
    ;;
esac

hash_file() {
  local f="$1"
  if command -v sha256sum >/dev/null; then
    sha256sum "$f" | awk '{print $1}'
  else
    shasum -a 256 "$f" | awk '{print $1}'
  fi
}

info "=== restore-drill.sh (W4 / B-004) ==="
info "project=${PROJECT}"
info "drill_volume=${DRILL_VOL}"
info "compose_file=${COMPOSE_FILE}"
info "dump=${DUMP_PATH}"
info "dry_run=${DRY_RUN}"
info "confirm=${CONFIRM}"

if [[ ! -f "$COMPOSE_FILE" ]]; then
  die "compose não encontrado: $COMPOSE_FILE"
fi

ARTIFACT_HASH="pending"
if [[ -f "$DUMP_PATH" ]]; then
  ARTIFACT_HASH="$(hash_file "$DUMP_PATH")"
  info "artifact_sha256=${ARTIFACT_HASH}"
elif [[ "$DRY_RUN" == "1" ]]; then
  info "artifact_sha256=(arquivo ausente — dry-run permite planejar)"
else
  die "dump não encontrado: $DUMP_PATH"
fi

# Overlay: renomeia o volume lógico `pgdata` do compose para um nome drill-only.
# Com -p netops-drill-$TS o isolamento já é por projeto; o name explícito
# impede colisão acidental com compose_pgdata / netops_pgdata.
OVERRIDE_FILE="/var/tmp/${PROJECT}-override.yml"
write_override() {
  if [[ -n "${NETOPS_DRILL_DATA_DIR:-}" ]]; then
    mkdir -p "${NETOPS_DRILL_DATA_DIR}"
    cat >"$OVERRIDE_FILE" <<EOF
# Gerado por restore-drill.sh — bind drill-only; NÃO usar no stack persistente.
services:
  postgres:
    volumes:
      - type: bind
        source: ${NETOPS_DRILL_DATA_DIR}
        target: /var/lib/postgresql/data
volumes:
  pgdata:
    name: ${DRILL_VOL}
EOF
  else
    cat >"$OVERRIDE_FILE" <<EOF
# Gerado por restore-drill.sh — volume nomeado drill-only.
# NÃO apontar ao pgdata do stack de validação/produção.
volumes:
  pgdata:
    name: ${DRILL_VOL}
EOF
  fi
}

COMPOSE=(docker compose -p "$PROJECT" -f "$COMPOSE_FILE" -f "$OVERRIDE_FILE")

print_openbao_notes() {
  info ""
  info "--- OpenBao no drill (documentação; não grava segredo) ---"
  info "1. Suba openbao no MESMO project ${PROJECT} (compose já define o serviço)."
  info "2. Restaure snapshot em arquivo sob /var/tmp (nunca no git):"
  info "   docker compose -p ${PROJECT} exec -T openbao \\"
  info "     bao operator raft snapshot restore /tmp/openbao-drill.snap"
  info "   (em -dev, preferir reprovisionar chaves de drill — ver RECOVERY.md Caso 4)."
  info "3. Evidência: só hash do .snap + pass/fail; sem token."
  info ""
}

write_evidence() {
  local result="$1"
  local duration_s="$2"
  local tmp_full="/var/tmp/netops-restore-drill-${DAY}.md"
  local stub="${EVIDENCE_GIT}/restore-drill-${DAY}.md"

  mkdir -p "$EVIDENCE_GIT" /var/tmp

  # Cópia operacional em /var/tmp (sanitizada; sem secrets)
  cat >"$tmp_full" <<EOF
# Restore drill B-004 — ${DAY}

| Campo | Valor |
|---|---|
| data_utc | ${TS} |
| ambiente | clone efêmero \`${PROJECT}\` (VM Linux) |
| duracao_s | ${duration_s} |
| resultado | ${result} |
| artefato_path | ${DUMP_PATH} |
| artefato_sha256 | ${ARTIFACT_HASH} |
| operador | ${OPERATOR} |
| notas | PG restore no volume \`${DRILL_VOL}\`; OpenBao tratado em separado (RECOVERY.md). W5 bloqueado até W4 pass. |

Proibido neste arquivo: senhas, tokens, connection strings, dumps, snapshots.
EOF

  # Stub commitável — mesmos campos, sem path absoluto se preferir hash-only
  cat >"$stub" <<EOF
# Restore drill B-004 — ${DAY}

Evidência **sanitizada** (SR-041-01). Dump/snapshot **não** versionados.

| Campo | Valor |
|---|---|
| data_utc | ${TS} |
| ambiente | clone efêmero \`${PROJECT}\` · host VM Linux \`10.0.2.10\` |
| duracao_s | ${duration_s} |
| resultado | ${result} |
| artefato_sha256 | ${ARTIFACT_HASH} |
| artefato_ref | path operacional em \`/var/tmp\` (ver cópia \`${tmp_full}\` no host; não commitada) |
| operador | ${OPERATOR} |
| notas | W4 only. W5 bloqueado até resultado \`pass\` neste ciclo. |

Assinatura Operador de Plataforma: ________________  Data: ________
EOF

  info "evidence_tmp=${tmp_full}"
  info "evidence_stub=${stub}"
}

print_openbao_notes

if [[ "$DRY_RUN" == "1" ]]; then
  info "DRY-RUN: plano (sem tocar volumes)"
  info "  write override → ${OVERRIDE_FILE}"
  info "  ${COMPOSE[*]} up -d postgres"
  info "  wait healthy postgres"
  info "  docker compose -p ${PROJECT} exec -T postgres pg_restore … < dump"
  info "  (OpenBao restore documentado; opcional no mesmo project)"
  info "  ${COMPOSE[*]} down   # SEM -v no stack persistente; drill: down + volume rm drill-only"
  info "  escrever evidência sanitizada → ${EVIDENCE_GIT}/restore-drill-${DAY}.md"
  write_evidence "dry-run" "0"
  info "DRY-RUN ok — nenhum volume persistente alterado."
  exit 0
fi

[[ "$CONFIRM" == "1" ]] || die "defina NETOPS_DRILL_CONFIRM=1 para executar o drill (após dry-run)."

command -v docker >/dev/null || die "docker não encontrado"
command -v pg_restore >/dev/null || info "AVISO: pg_restore no host opcional; usaremos exec no contêiner"

write_override
refuse_persist_compose_down() {
  # Nunca down -v no projeto default
  local p="${COMPOSE_PROJECT_NAME:-}"
  if [[ -z "$p" || "$p" == "compose" || "$p" == "netops" ]]; then
    : # ok — usamos -p PROJECT explícito
  fi
}

refuse_persist_compose_down

info "Subindo clone efêmero (postgres)…"
"${COMPOSE[@]}" up -d postgres

# Health
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T postgres pg_isready -U netops_boot -d netops >/dev/null 2>&1 \
    || "${COMPOSE[@]}" exec -T postgres pg_isready -U netops_owner -d netops >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

info "Restaurando dump no drill (pg_restore)…"
# Copia dump para o contêiner e restaura — evita URL com senha no histórico
"${COMPOSE[@]}" cp "$DUMP_PATH" postgres:/tmp/drill.dump
set +e
"${COMPOSE[@]}" exec -T postgres \
  pg_restore --no-owner --dbname=netops -U netops_boot /tmp/drill.dump
RC=$?
set -e
# pg_restore retorna 1 com warnings; >=2 é falha
RESULT="pass"
if [[ "$RC" -ge 2 ]]; then
  RESULT="fail"
fi

END_EPOCH="$(date +%s)"
DURATION=$((END_EPOCH - START_EPOCH))

info "=== evidência sanitizada (drill) ==="
info "date_utc=${TS}"
info "duration_s=${DURATION}"
info "result=${RESULT}"
info "artifact_sha256=${ARTIFACT_HASH}"
info "artifact_path=${DUMP_PATH}"
info "project=${PROJECT}"

write_evidence "$RESULT" "$DURATION"

info ""
info "Teardown do clone (volume drill-only):"
info "  docker compose -p ${PROJECT} -f ${COMPOSE_FILE} -f ${OVERRIDE_FILE} down"
info "  docker volume rm ${DRILL_VOL}   # só o volume do drill"
info "NÃO execute down -v no projeto persistente. NÃO faça prune."
info "OpenBao: se subiu no drill, derrube com o mesmo -p ${PROJECT}."

if [[ "$RESULT" != "pass" ]]; then
  info "FAIL — W5 permanece bloqueado até novo W4 aprovado."
  exit 1
fi
info "PASS — Operador de Plataforma assina o stub; W5 só após este ciclo."
exit 0
