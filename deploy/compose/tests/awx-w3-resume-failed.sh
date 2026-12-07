#!/usr/bin/env bash
# Retoma T1081/T1083/coverage no stack isolado já provisionado (sem rebuild completo).
# Não faz commit. Não usa down -v / prune.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
TESTES="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
STATE_DIR="${NETOPS_AWX_W3_STATE_DIR:-/tmp/netops-awx-w3-validation}"
export NETOPS_AWX_W3_STATE_DIR="$STATE_DIR"
export COMPOSE_PROJECT_NAME=netops-awx-w3-validation
LOG="/tmp/netops-awx-w3-resume-$(date +%Y%m%d-%H%M%S).log"
FW="$REPO_ROOT/deploy/host-firewall/awx-lab-callback-allowlist.sh"
T1028_APPLIED=0

COMPOSE_WEB=(
  docker compose --project-directory "$COMPOSE_DIR" --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.yml" -f "$COMPOSE_DIR/docker-compose.awx-w3-validation.yml"
)
COMPOSE_LAB=(
  docker compose --project-directory "$COMPOSE_DIR" --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.awx-lab.yml" -f "$COMPOSE_DIR/docker-compose.awx-lab-w3-validation.yml"
)

cleanup() {
  local ec=$?
  echo "== cleanup resume (exit=$ec) ==" | tee -a "$LOG"
  if [[ "$T1028_APPLIED" -eq 1 ]]; then
    sudo NETOPS_AWX_LAB_NET="${NETOPS_AWX_LAB_NET:-172.31.246.0/24}" \
      NETOPS_AWX_EDGE_NET="${NETOPS_AWX_EDGE_NET:-172.31.245.0/24}" \
      NETOPS_AWX_FW_TAG_PERMITE="${NETOPS_AWX_FW_TAG_PERMITE:-netops-awxw3-callback:permite}" \
      NETOPS_AWX_FW_TAG_NEGA="${NETOPS_AWX_FW_TAG_NEGA:-netops-awxw3-callback:nega}" \
      bash "$FW" remove 2>&1 | tee -a "$LOG" || true
  fi
  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_LAB[@]}" down --remove-orphans 2>&1 | tee -a "$LOG" || true
  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" down --remove-orphans 2>&1 | tee -a "$LOG" || true
  exit "$ec"
}
trap cleanup EXIT
exec > >(tee -a "$LOG") 2>&1

# shellcheck source=awx-w3-validation-env.sh
source "$TESTES/awx-w3-validation-env.sh"
set -a; source "$STATE_DIR/.env"; set +a

falhas=0
registrar() { falhas=$((falhas + 1)); echo "     FALHOU  $*"; }

echo "== resume: up web+lab (rebuild web para pegar awx-launch) =="
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d --build web
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_LAB[@]}" up -d --build
sleep 8

# garantir senhas alinhadas (idempotente)
"${COMPOSE_WEB[@]}" exec -T postgres psql -U netops_boot -d netops -v ON_ERROR_STOP=1 <<-EOSQL
ALTER ROLE netops_app PASSWORD '${APP_DB_PASSWORD}';
ALTER ROLE netops_admin PASSWORD '${NETOPS_ADMIN_PASSWORD}';
EOSQL

echo "== bootstrap OpenBao transit + claim-keys (dev perde estado no restart) =="
OPENBAO_ID=$("${COMPOSE_WEB[@]}" ps -q openbao)
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao secrets enable transit 2>/dev/null || echo "transit já habilitado"
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao write -f "transit/keys/netops-claim" type=ed25519 exportable=false allow_plaintext_backup=false \
  2>/dev/null || echo "chave netops-claim já existia"
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao read -format=json transit/keys/netops-claim \
  | python3 -c '
import json,sys,pathlib
destino=pathlib.Path("'"$STATE_DIR"'/claim-keys"); destino.mkdir(parents=True, exist_ok=True)
data=json.load(sys.stdin)["data"]["keys"]
for versao, dados in data.items():
    pub = dados["public_key"] if isinstance(dados, dict) else dados
    (destino / f"netops-claim.v{versao}.pub").write_text(pub + "\n")
    print(f"  pub v{versao}")
'
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d web worker
sleep 5

sudo NETOPS_AWX_LAB_NET="$NETOPS_AWX_LAB_NET" NETOPS_AWX_EDGE_NET="$NETOPS_AWX_EDGE_NET" \
  NETOPS_AWX_FW_TAG_PERMITE="$NETOPS_AWX_FW_TAG_PERMITE" NETOPS_AWX_FW_TAG_NEGA="$NETOPS_AWX_FW_TAG_NEGA" \
  bash "$FW" apply
T1028_APPLIED=1

if ! bash "$TESTES/awx-w3-callback-live.sh"; then registrar "callback live"; else echo "     PASSOU  callback live"; fi
if ! bash "$TESTES/awx-w3-sc119-e2e.sh"; then registrar "SC-119 E2E"; else echo "     PASSOU  SC-119"; fi

NCPU=$(nproc)
for i in $(seq 1 20); do
  LOAD=$(cut -d' ' -f1 /proc/loadavg | tr ',' '.')
  echo "load1=$LOAD ncpu=$NCPU ($i/20)"
  awk -v l="$LOAD" -v n="$NCPU" 'BEGIN{exit !(l>n+0.5)}' || break
  sleep 30
done
LOAD=$(cut -d' ' -f1 /proc/loadavg | tr ',' '.')
if awk -v l="$LOAD" -v n="$NCPU" 'BEGIN{exit !(l>n+1)}'; then
  echo "BLOQUEIO carga alta — coverage NÃO afrouxado (load=$LOAD)"
  registrar "coverage:gate skipped high load"
else
  if ( cd "$REPO_ROOT" && pnpm --filter web coverage:gate ); then
    echo "     PASSOU  coverage:gate"
  else
    registrar "coverage:gate"
  fi
fi

printf '\n== resume %d falha(s) — log: %s ==\n' "$falhas" "$LOG"
exit "$falhas"
