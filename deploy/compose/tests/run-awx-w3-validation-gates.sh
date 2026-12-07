#!/usr/bin/env bash
# Orquestra validação isolada AWX W3 na VM (T1081–T1083 + D-6-11 + coverage + worker).
#
# - COMPOSE_PROJECT_NAME=netops-awx-w3-validation
# - .env efêmero em /tmp/netops-awx-w3-validation (nunca de outro clone)
# - T1028 temporário com trap (tags netops-awxw3-callback:*)
# - down SEM -v no final; sem prune/reset
#
# Uso (VM, após sync):
#   bash deploy/compose/tests/run-awx-w3-validation-gates.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
TESTES="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
STATE_DIR="${NETOPS_AWX_W3_STATE_DIR:-/tmp/netops-awx-w3-validation}"
LOG="/tmp/netops-awx-w3-gates-$(date +%Y%m%d-%H%M%S).log"
export NETOPS_AWX_W3_STATE_DIR="$STATE_DIR"
export COMPOSE_PROJECT_NAME=netops-awx-w3-validation

FW="$REPO_ROOT/deploy/host-firewall/awx-lab-callback-allowlist.sh"
T1028_APPLIED=0

COMPOSE_WEB=(
  docker compose
  --project-directory "$COMPOSE_DIR"
  --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.yml"
  -f "$COMPOSE_DIR/docker-compose.awx-w3-validation.yml"
)
COMPOSE_LAB=(
  docker compose
  --project-directory "$COMPOSE_DIR"
  --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.awx-lab.yml"
  -f "$COMPOSE_DIR/docker-compose.awx-lab-w3-validation.yml"
)

cleanup() {
  local ec=$?
  echo "== cleanup (exit=$ec) ==" | tee -a "$LOG"
  if [[ "$T1028_APPLIED" -eq 1 ]]; then
    # Mesmas tags/subnets do apply — sem isto o script remove o default legado.
    sudo NETOPS_AWX_LAB_NET="${NETOPS_AWX_LAB_NET:-172.31.246.0/24}" \
      NETOPS_AWX_EDGE_NET="${NETOPS_AWX_EDGE_NET:-172.31.245.0/24}" \
      NETOPS_AWX_FW_TAG_PERMITE="${NETOPS_AWX_FW_TAG_PERMITE:-netops-awxw3-callback:permite}" \
      NETOPS_AWX_FW_TAG_NEGA="${NETOPS_AWX_FW_TAG_NEGA:-netops-awxw3-callback:nega}" \
      bash "$FW" remove 2>&1 | tee -a "$LOG" || true
    sudo NETOPS_AWX_LAB_NET="${NETOPS_AWX_LAB_NET:-172.31.246.0/24}" \
      NETOPS_AWX_EDGE_NET="${NETOPS_AWX_EDGE_NET:-172.31.245.0/24}" \
      NETOPS_AWX_FW_TAG_PERMITE="${NETOPS_AWX_FW_TAG_PERMITE:-netops-awxw3-callback:permite}" \
      NETOPS_AWX_FW_TAG_NEGA="${NETOPS_AWX_FW_TAG_NEGA:-netops-awxw3-callback:nega}" \
      bash "$FW" status 2>&1 | tee -a "$LOG" || true
  fi
  # Encerrar containers do projeto isolado — SEM -v.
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

titulo "0 pré-flight"
uptime
df -h / | tail -1
# shellcheck source=awx-w3-validation-env.sh
source "$TESTES/awx-w3-validation-env.sh"
# re-export env após source
set -a
# shellcheck source=/dev/null
source "$STATE_DIR/.env"
set +a
echo "LOG=$LOG"

titulo "1 Compose web isolado (postgres/redis/openbao/web/worker)"
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d --build
for i in $(seq 1 90); do
  id=$("${COMPOSE_WEB[@]}" ps -q postgres 2>/dev/null || true)
  [[ -n "$id" && "$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null)" == "healthy" ]] && break
  sleep 2
done
WEB_ID=$("${COMPOSE_WEB[@]}" ps -q web)
[[ -n "$WEB_ID" ]] || { registrar "web não subiu"; exit 1; }

titulo "2 migrações (volume novo — netops_boot superuser)"
# Volume fresco: netops_boot aplica tudo (incl. SET ROLE em 0019+). netops_owner
# sozinho falha em 0019 ("must be able to SET ROLE netops_admin").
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
# Confirma papéis
"${PSQL[@]}" -tAc "SELECT rolname FROM pg_roles WHERE rolname IN ('netops_owner','netops_admin','netops_app') ORDER BY 1;"

titulo "2b alinhar senhas dos papéis ao .env efêmero"
# 0001/0018 usam placeholders ('app'/'admin'); volume fresco precisa do .env isolado.
"${PSQL[@]}" -v ON_ERROR_STOP=1 <<-EOSQL
ALTER ROLE netops_app PASSWORD '${APP_DB_PASSWORD}';
ALTER ROLE netops_admin PASSWORD '${NETOPS_ADMIN_PASSWORD}';
EOSQL
REDE_DATA="${COMPOSE_PROJECT_NAME}_netops-data"
if ! docker run --rm --network "$REDE_DATA" -e PGPASSWORD="${APP_DB_PASSWORD}" postgres:16-alpine \
  psql -h postgres -U netops_app -d netops -c "SELECT 1" >/dev/null; then
  registrar "netops_app não autentica com APP_DB_PASSWORD"
  exit 1
fi
echo "     netops_app/netops_admin alinhados"

titulo "3 OpenBao transit + claim-keys"
OPENBAO_ID=$("${COMPOSE_WEB[@]}" ps -q openbao)
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao secrets enable transit 2>/dev/null || echo "transit já habilitado"
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao write -f "transit/keys/netops-claim" type=ed25519 exportable=false allow_plaintext_backup=false \
  2>/dev/null || echo "chave netops-claim já existia"
# Materializa chaves públicas no STATE_DIR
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

# Recreate web para montar claim-keys preenchidos
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_WEB[@]}" up -d web worker
sleep 8

titulo "5 Compose lab AWX (Rede-A no edge isolado)"
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" "${COMPOSE_LAB[@]}" up -d --build
sleep 5
API_ID=$("${COMPOSE_LAB[@]}" ps -q awx-lab-api)
API_NETS=$(docker inspect "$API_ID" --format '{{json .NetworkSettings.Networks}}')
echo "$API_NETS" | grep -q 'netops-edge\|awxw3-edge\|245\.' || { registrar "awx-lab-api sem edge"; exit 1; }
SIM_NETS=$(docker inspect "$("${COMPOSE_LAB[@]}" ps -q sim-iosxe-vlan)" --format '{{json .NetworkSettings.Networks}}')
if echo "$SIM_NETS" | grep -Eq 'netops-edge|245\.'; then
  registrar "simulador na edge"; exit 1
fi

titulo "6 T1028 apply (trap remove)"
sudo NETOPS_AWX_LAB_NET="$NETOPS_AWX_LAB_NET" NETOPS_AWX_EDGE_NET="$NETOPS_AWX_EDGE_NET" \
  NETOPS_AWX_FW_TAG_PERMITE="$NETOPS_AWX_FW_TAG_PERMITE" NETOPS_AWX_FW_TAG_NEGA="$NETOPS_AWX_FW_TAG_NEGA" \
  bash "$FW" apply
T1028_APPLIED=1
sudo NETOPS_AWX_LAB_NET="$NETOPS_AWX_LAB_NET" NETOPS_AWX_EDGE_NET="$NETOPS_AWX_EDGE_NET" \
  NETOPS_AWX_FW_TAG_PERMITE="$NETOPS_AWX_FW_TAG_PERMITE" NETOPS_AWX_FW_TAG_NEGA="$NETOPS_AWX_FW_TAG_NEGA" \
  bash "$FW" status

titulo "7 T1081 callback live lab → web:3443"
if ! bash "$TESTES/awx-w3-callback-live.sh"; then
  registrar "callback live"
else
  echo "     PASSOU  callback live"
fi

titulo "8 T1083 SC-119 E2E/axe"
if ! bash "$TESTES/awx-w3-sc119-e2e.sh"; then
  registrar "SC-119 E2E"
else
  echo "     PASSOU  SC-119"
fi

titulo "9 D-6-11 (10 idas + 4 rollbacks)"
if ! bash "$TESTES/awx-w3-d611-piloto.sh"; then
  registrar "D-6-11"
else
  echo "     PASSOU  D-6-11"
fi

titulo "10 carga → coverage:gate"
NCPU=$(nproc)
for i in $(seq 1 12); do
  LOAD=$(cut -d' ' -f1 /proc/loadavg | tr ',' '.')
  echo "load1=$LOAD ncpu=$NCPU ($i/12)"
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

titulo "11 worker gates"
WORKER_IMG=netops-worker-test-awxw3
if docker build -f deploy/compose/worker.Dockerfile --target test -t "$WORKER_IMG" .; then
  if docker run --rm "$WORKER_IMG" ./gates.sh; then
    echo "     PASSOU  worker gates"
  else
    registrar "worker gates"
  fi
else
  registrar "worker image build"
fi

titulo "12 evidência"
EVID="$REPO_ROOT/docs/reports/2026-09-13-awx-w3-validation-gates.md"
{
  echo "# AWX W3 validation gates $(date -u +%Y-%m-%dT%H:%MZ)"
  echo
  echo "- COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"
  echo "- STATE_DIR=$STATE_DIR (efêmero)"
  echo "- falhas=$falhas"
  echo "- LOG=$LOG"
  echo "- T1028 tags: $NETOPS_AWX_FW_TAG_PERMITE / $NETOPS_AWX_FW_TAG_NEGA"
  echo "- LAB_NET=$NETOPS_AWX_LAB_NET → EDGE_NET=$NETOPS_AWX_EDGE_NET:3443"
} > "$EVID"
echo "     escrito $EVID"

printf '\n== %d falha(s) — log: %s ==\n' "$falhas" "$LOG"
exit "$falhas"
