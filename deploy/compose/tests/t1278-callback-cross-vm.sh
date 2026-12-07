#!/usr/bin/env bash
# T1278 · Validação live: callback mTLS cross-VM (.81 → web:3443 .82).
#
# Autonomia de Laboratório. NÃO toca RB5009, WRITE, VLAN, launch HW.
# Serialize: firewall apply → Compose overlay .81 → testes → cleanup trap.
#
# Uso (em .82):
#   bash deploy/compose/tests/t1278-callback-cross-vm.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
FW="$REPO_ROOT/deploy/host-firewall/sc134-callback-cross-vm.sh"
REMOTE_HOST="${NETOPS_SC134_REMOTE_E2E:-netops-e2e-lab}"
REMOTE_REPO="${NETOPS_SC134_REMOTE_REPO:-/opt/netops/e2e-lab}"
WEB_NAME="${NETOPS_CALLBACK_WEB_CONTAINER:-compose-web-1}"
EVIDENCE_DIR="$REPO_ROOT/docs/ops/evidence"
STAMP="$(date -u +%Y%m%d)"
EVIDENCE="$EVIDENCE_DIR/t1278-callback-cross-vm-${STAMP}.md"

SRC_IP="${NETOPS_E2E_UNDERLAY_IP:-10.0.2.81}"
DST_IP="${NETOPS_DEV_A_UNDERLAY_IP:-10.0.2.82}"

cleanup_done=0
cleanup() {
  if [[ "$cleanup_done" -eq 1 ]]; then return 0; fi
  cleanup_done=1
  echo "== trap: remove regras cross-VM =="
  sudo bash "$FW" remove || true
  sudo bash "$FW" status || true
}
trap cleanup EXIT INT TERM

die() { echo "ERRO: $*" >&2; exit 1; }
log() { echo "$*"; }
ssh_e2e() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$REMOTE_HOST" "$@"; }
titulo() { echo; echo "== $* =="; }

titulo "0 pré-checagens"
docker inspect "$WEB_NAME" >/dev/null 2>&1 || die "contêiner web ausente ($WEB_NAME)"
ss -ltn | grep -qE '0\.0\.0\.0:3443|\[::\]:3443' && die "3443 publicado em wildcard — aborta"
bash "$FW" selftest | grep -q SELFTEST_OK || die "selftest"
bash "$FW" dry-run | grep -q DRY_RUN_OK || die "dry-run"

titulo "1 PKI leaf ownership no .81 (sem copiar chave)"
# issue.sh atribui uid 10101; se o leaf já existe com dono errado, o mTLS cliente falha.
ssh_e2e "sudo chown 10101:10101 '$REMOTE_REPO/deploy/compose/pki/awx-lab.key' \
  && sudo chmod 600 '$REMOTE_REPO/deploy/compose/pki/awx-lab.key'"

titulo "2 seed service_identity awx-lab (.82)"
dn=$(openssl x509 -in "$COMPOSE_DIR/pki/awx-lab.crt" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
fp=$(openssl x509 -in "$COMPOSE_DIR/pki/awx-lab.crt" -noout -fingerprint -sha256 | cut -d= -f2)
dn_sql=${dn//\'/\'\'}
fp_sql=${fp//\'/\'\'}
docker exec -i compose-postgres-1 psql -v ON_ERROR_STOP=1 -U netops_boot -d netops <<SQL
INSERT INTO service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
VALUES ('awx-lab', '${dn_sql}', '${fp_sql}', ARRAY['awx.callback']::text[], 'ativa')
ON CONFLICT (name) DO UPDATE
  SET subject_dn = EXCLUDED.subject_dn,
      fingerprint_sha256 = EXCLUDED.fingerprint_sha256,
      authorized_actions = EXCLUDED.authorized_actions,
      status = 'ativa';
SQL
log "service_identity awx-lab seeded"

titulo "3 apply allowlist cross-VM (.82)"
sudo NETOPS_SC134_CALLBACK_CROSS_VM_APPLY=1 \
  NETOPS_E2E_UNDERLAY_IP="$SRC_IP" \
  NETOPS_DEV_A_UNDERLAY_IP="$DST_IP" \
  bash "$FW" apply
sudo bash "$FW" status || true
cnt=$(sudo iptables -S DOCKER-USER 2>/dev/null | grep -F 'netops-sc134-cbx:permite' | wc -l | tr -d ' ')
[[ "$cnt" -ge 1 ]] || die "tag permite ausente após apply (cnt=$cnt)"

titulo "4 Compose overlay callback em .81"
scp -o BatchMode=yes -q \
  "$COMPOSE_DIR/docker-compose.awx-lab-dual-vm-callback.yml" \
  "${REMOTE_HOST}:${REMOTE_REPO}/deploy/compose/"

ssh_e2e "set -e
  ENVF='$REMOTE_REPO/deploy/compose/awx-lab/.env'
  test -f \"\$ENVF\" || { echo 'awx-lab/.env ausente' >&2; exit 2; }
  if grep -q '^NETOPS_DEV_A_UNDERLAY_IP=' \"\$ENVF\"; then
    sed -i 's/^NETOPS_DEV_A_UNDERLAY_IP=.*/NETOPS_DEV_A_UNDERLAY_IP=$DST_IP/' \"\$ENVF\"
  else
    echo 'NETOPS_DEV_A_UNDERLAY_IP=$DST_IP' >> \"\$ENVF\"
  fi
  CB='https://web:3443/api/internal/automacao/awx/callback'
  if grep -q '^AWX_LAB_CALLBACK_URL=' \"\$ENVF\"; then
    sed -i \"s|^AWX_LAB_CALLBACK_URL=.*|AWX_LAB_CALLBACK_URL=\$CB|\" \"\$ENVF\"
  else
    echo \"AWX_LAB_CALLBACK_URL=\$CB\" >> \"\$ENVF\"
  fi
  cd '$REMOTE_REPO/deploy/compose'
  docker compose -f docker-compose.awx-lab.yml \
    -f docker-compose.awx-lab-dual-vm-callback.yml \
    --env-file awx-lab/.env up -d --no-deps awx-lab-api
  sleep 4
"

API_ID=$(ssh_e2e "docker compose -f '$REMOTE_REPO/deploy/compose/docker-compose.awx-lab.yml' \
  -f '$REMOTE_REPO/deploy/compose/docker-compose.awx-lab-dual-vm-callback.yml' \
  --env-file '$REMOTE_REPO/deploy/compose/awx-lab/.env' -p compose ps -q awx-lab-api" | tr -d '[:space:]')
# fallback nome clássico
if [[ -z "$API_ID" ]]; then
  API_ID=$(ssh_e2e "docker ps -qf name=compose-awx-lab-api" | head -1 | tr -d '[:space:]')
fi
[[ -n "$API_ID" ]] || die "awx-lab-api id vazio"
log "awx-lab-api container ok"

titulo "5 TLS mTLS via hostname web (extra_hosts)"
ssh_e2e "docker exec $API_ID python -c \"
import socket, ssl
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
ctx.load_verify_locations('/etc/netops/pki/ca.crt')
ctx.load_cert_chain('/etc/netops/pki/awx-lab.crt', '/etc/netops/pki/awx-lab.key')
with socket.create_connection(('web', 3443), timeout=10) as s:
    with ctx.wrap_socket(s, server_hostname='web') as ss:
        print('tls_ok', ss.version())
\""

uuid_only() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }

titulo "6 callback POST claim A"
ORG=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc \
  "INSERT INTO organization (name, slug) VALUES ('T1278 CB','t1278cb')
   ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id;" | uuid_only)
ENV_ID=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc \
  "INSERT INTO environment (org_id, name, slug, kind)
   VALUES ('$ORG','Lab','lab','laboratorio')
   ON CONFLICT (org_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id;" | uuid_only)
USR=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc \
  "INSERT INTO app_user (login, password_hash) VALUES ('t1278-cb@t','x')
   ON CONFLICT (login) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id;" | uuid_only)
USR2=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc \
  "INSERT INTO app_user (login, password_hash) VALUES ('t1278-ex@t','x')
   ON CONFLICT (login) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id;" | uuid_only)
[[ -n "$ORG" && -n "$ENV_ID" && -n "$USR" && -n "$USR2" ]] || die "seed ids incompletos"

HASH=$(openssl rand -hex 32)
PB=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc "
INSERT INTO automation_playbook
  (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
   awx_job_template_id, created_by, version, active, homologation_status, lab_only,
   content_hash, rollback_declared)
VALUES ('$ORG','$ENV_ID','t1278-cb','T1278 CB','vlan','vlan',ARRAY['routeros']::text[],
  'lab-noop','$USR',1,true,'homologado',true,'$HASH',true)
ON CONFLICT (org_id, environment_id, slug, version) DO UPDATE
  SET content_hash = EXCLUDED.content_hash
RETURNING id;" | uuid_only)

PLAN=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc "
INSERT INTO automation_plan
  (org_id, environment_id, created_by, status, intent_text, plan_structured,
   impact_summary, conflict_count, has_blocking_conflicts, preview_hash)
VALUES ('$ORG','$ENV_ID','$USR','em_execucao','t1278-callback',
  '{\"target\":\"lab\",\"action\":\"callback\",\"parameters\":{},\"impact_summary\":\"x\",\"estimated_risk\":\"low\"}'::jsonb,
  '{\"target\":\"lab\"}'::jsonb,0,false,'hash-t1278-cb')
RETURNING id;" | uuid_only)

EXEC=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc "
INSERT INTO automation_execution
  (org_id, environment_id, plan_id, playbook_id, status, awx_job_id,
   correlation_id, requested_by, executed_by, started_at)
VALUES ('$ORG','$ENV_ID','$PLAN','$PB','em_execucao',NULL,
  'corr-t1278-cb','$USR','$USR2',now())
RETURNING id;" | uuid_only)
[[ -n "$EXEC" && -n "$PB" && -n "$PLAN" ]] || die "execution_id vazio"
log "execution seeded"

AUD=$(grep -E '^AWX_CALLBACK_CLAIM_AUDIENCE=' "$COMPOSE_DIR/.env" | cut -d= -f2- | tr -d '"' || true)
BAO_TOK=$(grep -E '^BAO_ROOT_TOKEN=' "$COMPOSE_DIR/.env" | cut -d= -f2- | tr -d '"' || true)
[[ -n "$AUD" && -n "$BAO_TOK" ]] || die "audiência/token OpenBao ausente no .env .82"

# Emite claim no contêiner web (node + rede data → OpenBao).
b64emit=$(base64 -w0 "$COMPOSE_DIR/tests/awx-w3-emit-callback-claim.mjs")
docker exec compose-web-1 sh -c "echo '$b64emit' | base64 -d > /tmp/emit-callback-claim.mjs"
CLAIM=$(docker exec \
  -e BAO_ADDR=http://openbao:8200 \
  -e BAO_TOKEN="$BAO_TOK" \
  -e BAO_CLAIM_KEY=netops-claim \
  -e AWX_CALLBACK_CLAIM_AUDIENCE="$AUD" \
  -e EXECUTION_ID="$EXEC" -e ORG_ID="$ORG" -e ENV_ID="$ENV_ID" \
  compose-web-1 node /tmp/emit-callback-claim.mjs)
docker exec compose-web-1 rm -f /tmp/emit-callback-claim.mjs
[[ -n "$CLAIM" && "$CLAIM" == *.* ]] || die "claim vazia"

# awx-lab-api é read_only: true — não usar docker cp; claim via env + tmpfs /tmp
ssh_e2e "docker exec \
  -e CLAIM=$(printf '%s' "$CLAIM" | base64 -w0) \
  -e EXEC=$EXEC \
  $API_ID \
  python -c \"
import json, os, ssl, base64
from http.client import HTTPSConnection
claim = base64.b64decode(os.environ['CLAIM']).decode()
exec_id = os.environ['EXEC']
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
ctx.load_verify_locations(cafile='/etc/netops/pki/ca.crt')
ctx.load_cert_chain('/etc/netops/pki/awx-lab.crt', '/etc/netops/pki/awx-lab.key')
body = json.dumps({
  'execution_id': exec_id,
  'awx_job_id': 't1278-smoke',
  'status': 'sucesso',
}).encode()
conn = HTTPSConnection('web', port=3443, context=ctx, timeout=15)
conn.request('POST', '/api/internal/automacao/awx/callback', body=body, headers={
  'Content-Type': 'application/json',
  'Accept': 'application/json',
  'x-service-claim': claim,
})
resp = conn.getresponse()
data = resp.read()
print('callback_http', resp.status)
if resp.status >= 400:
    raise SystemExit(data[:300].decode('utf-8', errors='replace'))
conn.close()
\""

ST=$(docker exec -i compose-postgres-1 psql -U netops_boot -d netops -tAc \
  "select status from automation_execution where id='$EXEC';" | tr -d '[:space:]' | grep -Eo '[a-z_]+' | head -1)
log "execution status=$ST"
[[ "$ST" == "sucesso" ]] || die "callback não atualizou execução (status=$ST)"

titulo "7 cleanup + verificação"
cleanup
fil=$(sudo iptables -S DOCKER-USER 2>/dev/null | grep -c 'netops-sc134-cbx' || true)
nat=$(sudo iptables -t nat -S PREROUTING 2>/dev/null | grep -c 'netops-sc134-cbx' || true)
[[ "${fil:-0}" == "0" && "${nat:-0}" == "0" ]] || die "regras cbx remanescentes fil=$fil nat=$nat"
ss -ltn | grep -qE '0\.0\.0\.0:3443|\[::\]:3443' && die "3443 publicado após teste"

titulo "8 evidência sanitizada"
mkdir -p "$EVIDENCE_DIR"
cat > "$EVIDENCE" <<EOF
# Evidência T1278 — callback mTLS cross-VM

| campo | valor |
|-------|-------|
| data_utc | $(date -u +%Y-%m-%dT%H:%M:%SZ) |
| resultado | pass |
| origem | awx-lab-api (.81) |
| destino | web:3443 (.82 edge, sem publish host) |
| transporte | DNAT underlay /32 + DOCKER-USER tagged \`netops-sc134-cbx:*\` |
| mtls | awx-lab client → web server (SAN DNS:web) |
| claim | purpose=awx_callback (Opção A) |
| execution_status_final | sucesso |
| publish_3443 | false |
| cleanup | apply+remove (tags=0) |
| rb5009_io | nenhum |
| write_cred | nenhum |

## Checks

| check | resultado |
|-------|-----------|
| selftest/dry-run script | pass |
| TLS handshake lab→web:3443 | pass |
| POST /api/internal/automacao/awx/callback | pass |
| cleanup tags cbx | pass |
| sem LISTEN 0.0.0.0:3443 | pass |

EOF
log "evidência: $EVIDENCE"
log "PASS t1278-callback-cross-vm"
