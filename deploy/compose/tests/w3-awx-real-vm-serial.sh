#!/usr/bin/env bash
# W3-AwxReal · orquestração serial na VM (T1028 + Rede-A + PKI + ensaio).
# Remoção T1028 SEMPRE via trap — inclusive em falha.
# NÃO: prune, down -v, reset, publish 3443, hardware, merge/push.
set -euo pipefail

RAIZ="${NETOPS_RAIZ:-$HOME/netops}"
cd "$RAIZ"
COMPOSE_DIR="$RAIZ/deploy/compose"
COMPOSE_PROD=(docker compose --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/docker-compose.yml")
COMPOSE_LAB=(docker compose --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/docker-compose.awx-lab.yml" --env-file "$COMPOSE_DIR/awx-lab/.env")
PKI="$COMPOSE_DIR/pki"
FW="$RAIZ/deploy/host-firewall/awx-lab-callback-allowlist.sh"
EVID="$RAIZ/docs/reports/2026-09-13-awx-real-w3-vm-evidencia.md"
AUD_CB="${AWX_CALLBACK_CLAIM_AUDIENCE:-netops-awx-lab:callback}"
CB_URL="${AWX_LAB_CALLBACK_URL:-https://web:3443/api/internal/automacao/awx/callback}"

T1028_APPLIED=0
cleanup() {
  local ec=$?
  echo "== cleanup T1028 (exit=$ec) =="
  if [[ "$T1028_APPLIED" -eq 1 ]]; then
    sudo bash "$FW" remove | tee /tmp/w3-t1028-remove.log || true
    sudo bash "$FW" status | tee /tmp/w3-t1028-status-final.log || true
    if grep -F 'netops-awxlab-callback' /tmp/w3-t1028-status-final.log >/dev/null 2>&1; then
      echo "AVISO: tags T1028 ainda visíveis após remove" >&2
    else
      echo "T1028 removido (tags ausentes no status)"
    fi
  fi
  exit "$ec"
}
trap cleanup EXIT

log() { printf '\n== %s ==\n' "$*"; }

log "0 carga / pré-flight"
uptime
df -h / | tail -1
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' | head -40

log "1 PKI awx-lab (idempotente)"
( cd "$PKI" && sudo bash issue.sh )
test -f "$PKI/awx-lab.crt" && test -f "$PKI/awx-lab.key"
openssl verify -CAfile "$PKI/ca.crt" "$PKI/awx-lab.crt"
DN=$(openssl x509 -in "$PKI/awx-lab.crt" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
FP=$(openssl x509 -in "$PKI/awx-lab.crt" -noout -fingerprint -sha256 | cut -d= -f2)
echo "DN=$DN"
echo "FP=$FP"

SKIP_PROD=1
if [[ -f "$COMPOSE_DIR/.env" ]] && [[ -n "$("${COMPOSE_PROD[@]}" ps -q postgres 2>/dev/null || true)" ]]; then
  SKIP_PROD=0
fi

log "2 service_identity awx-lab"
if [[ "$SKIP_PROD" -eq 1 ]]; then
  echo "SKIP: stack prod (postgres/web) não está UP — callback live adiado."
  echo "      Integração T1070/callback segue via Testcontainers."
else
  PSQL=( "${COMPOSE_PROD[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_owner -d netops )
  DN_SQL=${DN//\'/\'\'}
  FP_SQL=${FP//\'/\'\'}
  "${PSQL[@]}" <<SQL
INSERT INTO service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
VALUES ('awx-lab', '${DN_SQL}', '${FP_SQL}', ARRAY['awx.callback']::text[], 'ativa')
ON CONFLICT (name) DO UPDATE
  SET subject_dn = EXCLUDED.subject_dn,
      fingerprint_sha256 = EXCLUDED.fingerprint_sha256,
      authorized_actions = EXCLUDED.authorized_actions,
      status = 'ativa';
SQL
  "${PSQL[@]}" -c "SELECT name, subject_dn, status FROM service_identity WHERE name = 'awx-lab';"
fi

log "3 web env callback audience"
if [[ "$SKIP_PROD" -eq 1 ]]; then
  echo "skip recreate web"
else
  if ! grep -q '^AWX_CALLBACK_CLAIM_AUDIENCE=' "$COMPOSE_DIR/.env" 2>/dev/null; then
    echo "AWX_CALLBACK_CLAIM_AUDIENCE=$AUD_CB" >> "$COMPOSE_DIR/.env"
  fi
  "${COMPOSE_PROD[@]}" up -d web
  sleep 5
fi

log "4 Compose lab Rede-A + callback URL"
if ! grep -q '^AWX_LAB_CALLBACK_URL=' "$COMPOSE_DIR/awx-lab/.env" 2>/dev/null; then
  echo "AWX_LAB_CALLBACK_URL=$CB_URL" >> "$COMPOSE_DIR/awx-lab/.env"
fi
"${COMPOSE_LAB[@]}" up -d --build --force-recreate awx-lab-api
sleep 5
"${COMPOSE_LAB[@]}" ps
API_ID=$("${COMPOSE_LAB[@]}" ps -q awx-lab-api)
API_NETS=$(docker inspect "$API_ID" --format '{{json .NetworkSettings.Networks}}')
echo "awx-lab-api networks: $API_NETS"
echo "$API_NETS" | grep -q 'compose_netops-edge\|netops-edge' || { echo "FALHA: awx-lab-api sem edge"; exit 1; }
SIM_Q=$("${COMPOSE_LAB[@]}" ps -q sim-iosxe-vlan)
SIM_NETS=$(docker inspect "$SIM_Q" --format '{{json .NetworkSettings.Networks}}')
echo "sim-iosxe networks: $SIM_NETS"
if echo "$SIM_NETS" | grep -Eq 'compose_netops-edge|"netops-edge"'; then
  echo "FALHA: simulador anexado à edge"; exit 1
fi

log "5 T1028 apply + evidência"
sudo bash "$FW" status | tee /tmp/w3-t1028-status-antes.log || true
sudo bash "$FW" apply | tee /tmp/w3-t1028-apply.log
T1028_APPLIED=1
sudo bash "$FW" status | tee /tmp/w3-t1028-status-depois.log
grep -F 'netops-awxlab-callback:permite' /tmp/w3-t1028-status-depois.log
grep -F 'netops-awxlab-callback:nega' /tmp/w3-t1028-status-depois.log

log "6 smoke TLS lab→web:3443"
if [[ "$SKIP_PROD" -eq 1 ]]; then
  echo "skip — web prod down; T1028 rules still applied for validate/remove evidence"
else
  docker exec "$API_ID" python - <<'PY' || true
import socket, ssl
host, port = "web", 3443
print("resolvendo", host, "→", socket.getaddrinfo(host, port)[0][4])
ctx = ssl.create_default_context(cafile="/etc/netops/pki/ca.crt")
ctx.load_cert_chain("/etc/netops/pki/awx-lab.crt", "/etc/netops/pki/awx-lab.key")
with socket.create_connection((host, port), timeout=5) as sock:
    with ctx.wrap_socket(sock, server_hostname=host) as ssock:
        print("tls_ok", ssock.version(), "cipher", ssock.cipher()[0])
PY
fi

log "7 integração T1070 + callback mTLS (Testcontainers)"
set +e
( cd apps/web && pnpm exec vitest run \
  tests/integration/automacao-awx-real-isolation.spec.ts \
  tests/integration/awx-callback-mtls.spec.ts ) 2>&1 | tee /tmp/w3-integration-slice.log | tail -60
INT_EC=${PIPESTATUS[0]}
set -e
echo "integration_exit=$INT_EC" | tee /tmp/w3-integration-result.txt

log "8 carga antes de coverage"
NCPU=$(nproc)
for i in 1 2 3 4 5 6 7 8; do
  LOAD=$(cut -d' ' -f1 /proc/loadavg | tr ',' '.')
  echo "load1=$LOAD ncpu=$NCPU ($i/8)"
  awk -v l="$LOAD" -v n="$NCPU" 'BEGIN{exit !(l>n+0.5)}' || break
  echo "carga alta — aguardando 45s"
  sleep 45
done
LOAD=$(cut -d' ' -f1 /proc/loadavg | tr ',' '.')
echo "load1 final pré-coverage=$LOAD"
if awk -v l="$LOAD" -v n="$NCPU" 'BEGIN{exit !(l>n+1)}'; then
  echo "BLOQUEIO: carga ainda alta — coverage NÃO afrouxado"
  echo "coverage_skipped_high_load load=$LOAD" > /tmp/w3-coverage-result.txt
else
  log "9 coverage:gate"
  set +e
  ( cd apps/web && pnpm coverage:gate ) 2>&1 | tee /tmp/w3-coverage.log | tail -60
  echo "coverage_exit=${PIPESTATUS[0]}" | tee /tmp/w3-coverage-result.txt
  set -e
fi

log "10 evidência"
{
  echo "# W3 VM evidência $(date -u +%Y-%m-%dT%H:%MZ)"
  echo
  echo "- SKIP_PROD=$SKIP_PROD"
  echo "- DN lab: \`$DN\`"
  echo
  echo "## T1028 apply"
  echo '```'
  cat /tmp/w3-t1028-apply.log 2>/dev/null || true
  echo '--- status ---'
  cat /tmp/w3-t1028-status-depois.log 2>/dev/null || true
  echo '```'
  echo
  echo "## Rede-A"
  echo "- awx-lab-api dual-home: ver inspect acima"
  echo "- sims fora da edge: ok"
  echo
  echo "## Integração"
  echo '```'
  tail -40 /tmp/w3-integration-slice.log 2>/dev/null || true
  echo '```'
  echo
  echo "## Coverage"
  cat /tmp/w3-coverage-result.txt 2>/dev/null || true
} > "$EVID"

log "fim ensaio — trap remove T1028"
# se integração falhou, propaga após cleanup
if [[ "${INT_EC:-0}" -ne 0 ]]; then
  exit "$INT_EC"
fi
