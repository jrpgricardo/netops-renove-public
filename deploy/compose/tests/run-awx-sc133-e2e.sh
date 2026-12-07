#!/usr/bin/env bash
# Orquestra SC-133 (T1240) na VM netops-e2e-lab — simulador RouterOS VLAN.
#
# - COMPOSE_PROJECT_NAME=netops-awx-sc133-routeros
# - STATE_DIR=/tmp/netops-awx-sc133-routeros (.env efêmero; nunca do W3/SC-119)
# - Overlays próprios: awx-sc133-validation / awx-lab-sc133-validation
# - NÃO chama awx-lab-callback-allowlist.sh apply nem remove (nftables proibido neste fluxo)
# - Antes do E2E: status read-only; se allowlist ausente, imprime bloqueio e ainda tenta seed+Playwright
# - cleanup: compose down --remove-orphans SEM -v; sem prune
#
# Uso (VM .81, após sync + confirmação explícita):
#   bash deploy/compose/tests/run-awx-sc133-e2e.sh
#
# VMs: autorizada netops-e2e-lab (10.0.2.81). Proibidas: .80 em paralelo, .84/.85/.86, RB5009.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
TESTES="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
STATE_DIR="${NETOPS_AWX_SC133_STATE_DIR:-/tmp/netops-awx-sc133-routeros}"
LOG="/tmp/netops-awx-sc133-e2e-$(date +%Y%m%d-%H%M%S).log"
export NETOPS_AWX_SC133_STATE_DIR="$STATE_DIR"
export COMPOSE_PROJECT_NAME=netops-awx-sc133-routeros

FW="$REPO_ROOT/deploy/host-firewall/awx-lab-callback-allowlist.sh"

COMPOSE_WEB=(
  docker compose
  --project-directory "$COMPOSE_DIR"
  --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.yml"
  -f "$COMPOSE_DIR/docker-compose.awx-sc133-validation.yml"
)
COMPOSE_LAB=(
  docker compose
  --project-directory "$COMPOSE_DIR"
  --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.awx-lab.yml"
  -f "$COMPOSE_DIR/docker-compose.awx-lab-sc133-validation.yml"
)

cleanup() {
  local ec=$?
  echo "== cleanup SC-133 (exit=$ec) — sem nftables apply/remove; sem -v/prune ==" | tee -a "$LOG"
  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_LAB[@]}" down --remove-orphans 2>&1 | tee -a "$LOG" || true
  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" down --remove-orphans 2>&1 | tee -a "$LOG" || true
  exit "$ec"
}
trap cleanup EXIT

exec > >(tee -a "$LOG") 2>&1

titulo() { printf '\n== %s ==\n' "$*"; }
falhas=0
registrar() { falhas=$((falhas + 1)); echo "     FALHOU  $*"; }

cd "$REPO_ROOT"

titulo "0 pré-flight SC-133"
uptime
df -h / | tail -1
# shellcheck source=awx-sc133-validation-env.sh
source "$TESTES/awx-sc133-validation-env.sh"
set -a
# shellcheck source=/dev/null
source "$STATE_DIR/.env"
set +a
export NETOPS_AWX_SC133_STATE_DIR="$STATE_DIR"
echo "LOG=$LOG"
echo "STATE_DIR=$STATE_DIR COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"

titulo "1 Compose web isolado (postgres/redis/openbao/web/worker)"
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d --build
for i in $(seq 1 90); do
  id=$("${COMPOSE_WEB[@]}" ps -q postgres 2>/dev/null || true)
  [[ -n "$id" && "$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null)" == "healthy" ]] && break
  sleep 2
done
WEB_ID=$("${COMPOSE_WEB[@]}" ps -q web)
[[ -n "$WEB_ID" ]] || { registrar "web não subiu"; exit 1; }

titulo "2 migrações (volume — netops_boot)"
PSQL=( "${COMPOSE_WEB[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_boot -d netops )
"${PSQL[@]}" -c "CREATE TABLE IF NOT EXISTS schema_migrations (
  versao text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now());"
executadas=0
for arquivo in "$REPO_ROOT"/db/migrations/*.sql; do
  base=$(basename "$arquivo")
  if [[ "$("${PSQL[@]}" -tAc "SELECT 1 FROM schema_migrations WHERE versao = '${base}' LIMIT 1")" == "1" ]]; then
    continue
  fi
  echo "     aplicando $base (netops_boot)"
  if ! { cat "$arquivo"; echo "INSERT INTO schema_migrations (versao) VALUES ('${base}');"; } | "${PSQL[@]}"; then
    registrar "migração $base"
    exit 1
  fi
  executadas=$((executadas + 1))
done
echo "     $executadas migração(ões) nova(s)"

titulo "2b alinhar senhas dos papéis ao .env efêmero"
"${PSQL[@]}" -v ON_ERROR_STOP=1 <<-EOSQL
ALTER ROLE netops_app PASSWORD '${APP_DB_PASSWORD}';
ALTER ROLE netops_admin PASSWORD '${NETOPS_ADMIN_PASSWORD}';
EOSQL

titulo "3 OpenBao transit + claim-keys"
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
ls -la "$STATE_DIR/claim-keys"

titulo "4 service_identity (web + worker + awx-lab)"
seed_id() {
  local nome="$1" cert="$2" acoes_sql="$3"
  local dn fp dn_sql fp_sql
  dn=$(openssl x509 -in "$cert" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
  fp=$(openssl x509 -in "$cert" -noout -fingerprint -sha256 | cut -d= -f2)
  dn_sql=${dn//\'/\'\'}
  fp_sql=${fp//\'/\'\'}
  "${COMPOSE_WEB[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_owner -d netops <<SQL
INSERT INTO service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
VALUES ('${nome}', '${dn_sql}', '${fp_sql}', ARRAY[${acoes_sql}]::text[], 'ativa')
ON CONFLICT (name) DO UPDATE
  SET subject_dn = EXCLUDED.subject_dn,
      fingerprint_sha256 = EXCLUDED.fingerprint_sha256,
      authorized_actions = EXCLUDED.authorized_actions,
      status = 'ativa';
SQL
}
seed_id "web" "$STATE_DIR/pki/app.crt" "'audit.ingest'"
seed_id "worker" "$STATE_DIR/pki/worker.crt" "'preflight.run','audit.ingest'"
seed_id "awx-lab" "$STATE_DIR/pki/awx-lab.crt" "'awx.callback'"

COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d web worker
sleep 8

titulo "5 Compose lab AWX (Rede-A no edge isolado SC-133)"
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_LAB[@]}" up -d --build
sleep 5
API_ID=$("${COMPOSE_LAB[@]}" ps -q awx-lab-api)
[[ -n "$API_ID" ]] || { registrar "awx-lab-api não subiu"; exit 1; }
API_NETS=$(docker inspect "$API_ID" --format '{{json .NetworkSettings.Networks}}')
echo "$API_NETS" | grep -qE 'netops-edge|sc133-edge|248\.' || { registrar "awx-lab-api sem edge"; exit 1; }

# Health do lab API no host port SC-133 (28600).
for i in $(seq 1 30); do
  if curl -sf -o /dev/null -H "Authorization: Bearer ${AWX_LAB_API_TOKEN}" \
       "http://127.0.0.1:28600/api/v2/ping/" 2>/dev/null \
    || curl -sf -o /dev/null "http://127.0.0.1:28600/" 2>/dev/null; then
    echo "     awx-lab-api healthy em :28600"
    break
  fi
  [[ "$i" -eq 30 ]] && echo "     AVISO: awx-lab-api :28600 ainda sem resposta HTTP (prosseguindo)"
  sleep 2
done

titulo "6 callback allowlist — SOMENTE status (read-only; sem apply/remove)"
# status() do script FW grep legado; também inspeciona tags SC-133 read-only.
sudo bash "$FW" status 2>&1 || true
ALLOWLIST_OK=0
if sudo iptables -S DOCKER-USER 2>/dev/null | grep -qE \
  'netops-awxsc133-callback:permite|netops-awxw3-callback:permite|netops-awxlab-callback:permite'; then
  ALLOWLIST_OK=1
  echo "     allowlist de callback detectada (read-only)"
else
  echo "BLOQUEIO: allowlist de callback AUSENTE."
  echo "  Este orquestrador NÃO aplica nftables (pedido explícito)."
  echo "  Callbacks AWX lab → web:3443 podem falhar no Playwright."
  echo "  Opção: aplicar T1028 fora deste script (subnets SC-133 249→248) antes de reexecutar,"
  echo "  ou aceitar falha parcial de callback neste ensaio."
  echo "  Prosseguindo seed+Playwright mesmo assim…"
fi

titulo "7 SC-133 seed + Playwright (+ rollback Tower opcional)"
export PLAYWRIGHT_BASE_URL="${PLAYWRIGHT_BASE_URL:-http://127.0.0.1:23100}"
if ! bash "$TESTES/awx-sc133-e2e.sh"; then
  registrar "SC-133 E2E"
else
  echo "     PASSOU  SC-133"
fi

titulo "8 evidência resumida"
echo "- COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"
echo "- STATE_DIR=$STATE_DIR"
echo "- PLAYWRIGHT_BASE_URL=${PLAYWRIGHT_BASE_URL:-http://127.0.0.1:23100}"
echo "- allowlist_present=$ALLOWLIST_OK"
echo "- falhas=$falhas"
echo "- LOG=$LOG"
echo "- FW apply/remove: NÃO executados"

printf '\n== %d falha(s) — log: %s ==\n' "$falhas" "$LOG"
exit "$falhas"
