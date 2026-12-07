#!/usr/bin/env bash
# T1081 · Callback live lab → web:3443 (mTLS + claim A) no projeto isolado.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
TESTES="$(cd "$(dirname "$0")" && pwd)"
STATE_DIR="${NETOPS_AWX_W3_STATE_DIR:-/tmp/netops-awx-w3-validation}"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
# shellcheck source=/dev/null
set -a; source "$STATE_DIR/.env"; set +a
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-awx-w3-validation}"

COMPOSE_WEB=(
  docker compose --project-directory "$COMPOSE_DIR" --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.yml" -f "$COMPOSE_DIR/docker-compose.awx-w3-validation.yml"
)
COMPOSE_LAB=(
  docker compose --project-directory "$COMPOSE_DIR" --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.awx-lab.yml" -f "$COMPOSE_DIR/docker-compose.awx-lab-w3-validation.yml"
)
# netops_boot: BYPASSRLS — seed administrativo fora do caminho da app (como Inc3A).
PSQL=( "${COMPOSE_WEB[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_boot -d netops )
uuid_only() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }

API_ID=$("${COMPOSE_LAB[@]}" ps -q awx-lab-api)
[[ -n "$API_ID" ]] || { echo "awx-lab-api down" >&2; exit 2; }

echo "== TLS lab→web:3443 =="
docker exec "$API_ID" python - <<'PY'
import socket, ssl
ctx = ssl.create_default_context(cafile="/etc/netops/pki/ca.crt")
ctx.load_cert_chain("/etc/netops/pki/awx-lab.crt", "/etc/netops/pki/awx-lab.key")
with socket.create_connection(("web", 3443), timeout=8) as s:
    with ctx.wrap_socket(s, server_hostname="web") as ss:
        print("tls_ok", ss.version())
PY

echo "== seed tenant mínimo =="
ORG=$("${PSQL[@]}" -tAc "INSERT INTO organization (name, slug) VALUES ('AWX W3 Val','awxw3val')
  ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id;" | uuid_only)
ENV_ID=$("${PSQL[@]}" -tAc "INSERT INTO environment (org_id, name, slug, kind)
  VALUES ('$ORG','Lab','lab','laboratorio')
  ON CONFLICT (org_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id;" | uuid_only)
USR=$("${PSQL[@]}" -tAc "INSERT INTO app_user (login, password_hash) VALUES ('awxw3-req@t','x')
  ON CONFLICT (login) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id;" | uuid_only)
USR2=$("${PSQL[@]}" -tAc "INSERT INTO app_user (login, password_hash) VALUES ('awxw3-exec@t','x')
  ON CONFLICT (login) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id;" | uuid_only)
[[ -n "$ORG" && -n "$ENV_ID" && -n "$USR" && -n "$USR2" ]] || {
  echo "seed ids incompletos org=$ORG env=$ENV_ID usr=$USR" >&2; exit 2
}

# Tower lab não lista /job_templates/ — IDs fixos do catálogo (ADR-0034).
JT=lab-iosxe-vlan
curl -fsS -H "Authorization: Bearer $AWX_LAB_API_TOKEN" \
  "http://127.0.0.1:28500/api/v2/job_templates/${JT}/" >/dev/null

HASH=$(openssl rand -hex 32)
PB=$("${PSQL[@]}" -tAc "
INSERT INTO automation_playbook
  (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
   awx_job_template_id, created_by, version, active, homologation_status, lab_only,
   content_hash, rollback_declared)
VALUES ('$ORG','$ENV_ID','vlan-w3-cb','VLAN W3 CB','vlan','vlan',ARRAY['cisco_ios_xe']::text[],
  '$JT','$USR',1,true,'homologado',true,'$HASH',true)
ON CONFLICT (org_id, environment_id, slug, version) DO UPDATE
  SET awx_job_template_id = EXCLUDED.awx_job_template_id
RETURNING id;" | uuid_only)

PLAN=$("${PSQL[@]}" -tAc "
INSERT INTO automation_plan
  (org_id, environment_id, created_by, status, intent_text, plan_structured,
   impact_summary, conflict_count, has_blocking_conflicts, preview_hash)
VALUES ('$ORG','$ENV_ID','$USR','em_execucao','callback-live',
  '{\"target\":\"sim\",\"action\":\"vlan\",\"parameters\":{},\"impact_summary\":\"x\",\"estimated_risk\":\"medium\"}'::jsonb,
  '{\"target\":\"sim\"}'::jsonb,0,false,'hash-w3-cb')
RETURNING id;" | uuid_only)

EXEC=$("${PSQL[@]}" -tAc "
INSERT INTO automation_execution
  (org_id, environment_id, plan_id, playbook_id, status, awx_job_id,
   correlation_id, requested_by, executed_by, started_at)
VALUES ('$ORG','$ENV_ID','$PLAN','$PB','em_execucao',NULL,
  'corr-w3-cb','$USR','$USR2',now())
RETURNING id;" | uuid_only)
echo "execution_id=$EXEC jt=$JT"

echo "== emitir claim A (Transit) =="
NET_DATA="${COMPOSE_PROJECT_NAME}_netops-data"
CLAIM=$(docker run --rm --network "$NET_DATA" \
  -e BAO_ADDR=http://openbao:8200 \
  -e BAO_TOKEN="$BAO_ROOT_TOKEN" \
  -e BAO_CLAIM_KEY=netops-claim \
  -e AWX_CALLBACK_CLAIM_AUDIENCE="$AWX_CALLBACK_CLAIM_AUDIENCE" \
  -e EXECUTION_ID="$EXEC" -e ORG_ID="$ORG" -e ENV_ID="$ENV_ID" \
  -v "$TESTES/awx-w3-emit-callback-claim.mjs:/emit.mjs:ro" \
  node:20-alpine node /emit.mjs)
[[ -n "$CLAIM" && "$CLAIM" == *.* ]] || { echo "claim vazia" >&2; exit 2; }

echo "== launch Tower com callback_claim =="
CLAIM_FILE=$(mktemp)
printf '%s' "$CLAIM" > "$CLAIM_FILE"
BODY_FILE=$(mktemp)
python3 - "$CLAIM_FILE" "$EXEC" "$AWX_LAB_SIM_TOKEN" > "$BODY_FILE" <<'PY'
import json, sys
claim = open(sys.argv[1]).read()
exec_id, sim_tok = sys.argv[2], sys.argv[3]
print(json.dumps({
  "extra_vars": {
    "execution_id": exec_id,
    "vlan_id": "42",
    "name": "w3-cb",
    "state": "present",
  },
  "credential_injection": {"auth_method": "api_token", "secret": sim_tok},
  "callback_claim": claim,
}))
PY
LAUNCH=$(curl -fsS -X POST \
  -H "Authorization: Bearer $AWX_LAB_API_TOKEN" \
  -H "content-type: application/json" \
  --data-binary @"$BODY_FILE" \
  "http://127.0.0.1:28500/api/v2/job_templates/${JT}/launch/")
rm -f "$CLAIM_FILE" "$BODY_FILE"
echo "$LAUNCH" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("job", d.get("id") or d.get("job"))'

for i in $(seq 1 45); do
  ST=$("${PSQL[@]}" -tAc "select status from automation_execution where id='$EXEC';" | tr -d '[:space:]')
  echo "status=$ST ($i)"
  case "$ST" in sucesso|sucesso_parcial|falhou|pos_checagem_falhou) break ;; esac
  sleep 2
done
case "$ST" in
  sucesso|sucesso_parcial|falhou|pos_checagem_falhou)
    echo "PASSOU callback live (status=$ST)" ;;
  *)
    echo "FALHOU callback live (status=$ST)" >&2
    docker logs "$API_ID" 2>&1 | tail -50 >&2
    exit 1 ;;
esac
