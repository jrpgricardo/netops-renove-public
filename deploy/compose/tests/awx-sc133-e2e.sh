#!/usr/bin/env bash
# T1240 / SC-133 — seed + Playwright contra Compose isolado (web :23100).
# Org distinta de SC-119 (`awx-sc133`). lab_class=lab_routeros_vlan (sem enum novo).
# Sem Testcontainers; seed administrativo no PG/OpenBao do projeto.
# NÃO aplica/remove nftables.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
STATE_DIR="${NETOPS_AWX_SC133_STATE_DIR:-/tmp/netops-awx-sc133-routeros}"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
# shellcheck source=/dev/null
set -a; source "$STATE_DIR/.env"; set +a
export NETOPS_AWX_SC133_STATE_DIR="$STATE_DIR"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-awx-sc133-routeros}"
export NETOPS_AWX_LAB_E2E=1
export PLAYWRIGHT_BASE_URL="${PLAYWRIGHT_BASE_URL:-http://127.0.0.1:23100}"
AWX_LAB_HOST_PORT="${AWX_LAB_HOST_PORT:-28600}"
AWX_LAB_BASE="${AWX_LAB_BASE_URL:-http://127.0.0.1:${AWX_LAB_HOST_PORT}}"

COMPOSE_WEB=(
  docker compose --project-directory "$COMPOSE_DIR" --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.yml" -f "$COMPOSE_DIR/docker-compose.awx-sc133-validation.yml"
)
PSQL=( "${COMPOSE_WEB[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_boot -d netops )
OPENBAO_ID=$("${COMPOSE_WEB[@]}" ps -q openbao)
[[ -n "$OPENBAO_ID" ]] || { echo "openbao down" >&2; exit 2; }

# Hashes CONTENT_HASHES.md (lab_routeros_bridge_vlan / rollback_routeros_bridge_vlan)
HASH_ROS=c4ec97e3247a2f8884b3aa7e51fd305c8d3496729f8c6f2efcadb2c29870b968
HASH_ROS_RB=fc19279235054a97e7fca6e48ed5d095d424c69377de06a891864fd089d92e04

ADMIN_LOGIN=admin@awx-sc133.test
ADMIN_SECRET=administrador-do-e2e-sc133-1
GESTOR_LOGIN=gestor@awx-sc133.test
GESTOR_SECRET=gestor-do-e2e-sc133-1

cd "$REPO_ROOT/apps/web"

echo "== hash senhas (argon2id) =="
ADMIN_HASH=$(S="$ADMIN_SECRET" pnpm exec tsx -e 'import {hashPassword} from "./lib/auth/authenticate.ts"; hashPassword(process.env.S!).then((h)=>console.log(h))')
GESTOR_HASH=$(S="$GESTOR_SECRET" pnpm exec tsx -e 'import {hashPassword} from "./lib/auth/authenticate.ts"; hashPassword(process.env.S!).then((h)=>console.log(h))')
[[ -n "$ADMIN_HASH" && -n "$GESTOR_HASH" ]] || { echo "hash senha falhou" >&2; exit 2; }

echo "== seed tenant + catálogo lab RouterOS VLAN =="
"${PSQL[@]}" <<SQL
INSERT INTO organization (name, slug) VALUES ('AWX SC133 RouterOS','awx-sc133')
  ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name;
INSERT INTO environment (org_id, name, slug, kind)
  SELECT id, 'Lab', 'lab', 'laboratorio' FROM organization WHERE slug='awx-sc133'
  ON CONFLICT (org_id, slug) DO UPDATE SET name = EXCLUDED.name;

INSERT INTO app_user (login, password_hash) VALUES
  ('${ADMIN_LOGIN}', '${ADMIN_HASH}'),
  ('${GESTOR_LOGIN}', '${GESTOR_HASH}')
ON CONFLICT (login) DO UPDATE SET password_hash = EXCLUDED.password_hash;

INSERT INTO user_membership (org_id, environment_id, user_id, role)
SELECT o.id, e.id, u.id, 'admin_plataforma'
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awx-sc133'
   AND NOT EXISTS (
     SELECT 1 FROM user_membership m
      WHERE m.org_id=o.id AND m.environment_id=e.id AND m.user_id=u.id);

INSERT INTO user_membership (org_id, environment_id, user_id, role)
SELECT o.id, e.id, u.id, 'gestor'
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${GESTOR_LOGIN}'
 WHERE o.slug='awx-sc133'
   AND NOT EXISTS (
     SELECT 1 FROM user_membership m
      WHERE m.org_id=o.id AND m.environment_id=e.id AND m.user_id=u.id);

INSERT INTO credential (org_id, environment_id, alias, auth_method, vault_path, vault_version, owner_user_id)
SELECT o.id, e.id, 'sim-lab-token', 'api_token', 'awx-sc133/sim-token', 1, u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awx-sc133'
ON CONFLICT (environment_id, alias) DO UPDATE
  SET vault_path = EXCLUDED.vault_path, vault_version = EXCLUDED.vault_version, auth_method = EXCLUDED.auth_method;

INSERT INTO device (
  org_id, environment_id, name, management_address, management_port,
  vendor_id, platform_id, site, origin, inventory_state, validation_state,
  last_validated_at, credential_id
)
SELECT o.id, e.id, 'sim-routeros-vlan', 'sim-routeros-vlan', 8490,
       'mikrotik', 'routeros', 'LAB', 'manual', 'pending_reconciliation', 'validated',
       now(), c.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN credential c ON c.environment_id=e.id AND c.alias='sim-lab-token'
 WHERE o.slug='awx-sc133'
   AND NOT EXISTS (SELECT 1 FROM device d WHERE d.org_id=o.id AND d.name='sim-routeros-vlan');

UPDATE device SET credential_id = c.id, validation_state='validated', management_address=d.name
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN credential c ON c.environment_id=e.id AND c.alias='sim-lab-token'
  JOIN device d ON d.org_id=o.id AND d.environment_id=e.id
 WHERE o.slug='awx-sc133' AND device.id = d.id AND d.name='sim-routeros-vlan';

INSERT INTO automation_inventory_binding
  (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
SELECT o.id, e.id, d.id, 'lab_routeros_vlan', 'sim-routeros-vlan', u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN device d ON d.org_id=o.id AND d.name='sim-routeros-vlan'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awx-sc133'
ON CONFLICT (org_id, environment_id, device_id, lab_class) DO UPDATE
  SET inventory_name = EXCLUDED.inventory_name, active = true;

INSERT INTO automation_device_backup_evidence
  (org_id, environment_id, device_id, captured_at, source)
SELECT o.id, e.id, d.id, now(), 'lab-seed'
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN device d ON d.org_id=o.id AND d.name='sim-routeros-vlan'
 WHERE o.slug='awx-sc133';

INSERT INTO automation_vendor_write_limit
  (org_id, environment_id, vendor, command_class, allowed, updated_by)
SELECT o.id, e.id, 'routeros', 'vlan', true, u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awx-sc133'
ON CONFLICT (org_id, environment_id, vendor, command_class) DO UPDATE SET allowed = true;

INSERT INTO automation_change_window
  (org_id, environment_id, starts_at, ends_at, justification, risk_scope, created_by)
SELECT o.id, e.id, now() - interval '1 hour', now() + interval '12 hours',
       'Janela SC-133 RouterOS VLAN', ARRAY['lab']::text[], u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awx-sc133'
   AND NOT EXISTS (
     SELECT 1 FROM automation_change_window w
      WHERE w.org_id=o.id AND w.environment_id=e.id
        AND w.starts_at <= now() AND w.ends_at > now());

INSERT INTO automation_awx_instance
  (org_id, environment_id, label, version_pin, callback_audience, status, last_health_at, updated_by)
SELECT o.id, e.id, 'awx-lab', '0.1.0-lab', '${AWX_CALLBACK_CLAIM_AUDIENCE}', 'saudavel', now(), u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awx-sc133'
ON CONFLICT (org_id, environment_id) DO UPDATE
  SET callback_audience = EXCLUDED.callback_audience,
      status = 'saudavel', last_health_at = now();

INSERT INTO automation_playbook
  (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
   awx_job_template_id, created_by, version, active, homologation_status, lab_only,
   content_hash, rollback_declared)
SELECT o.id, e.id, p.slug, p.nome, p.ptype, p.cmd, p.plats::text[],
       p.jt, u.id, 1, true, 'homologado', true, p.hash, true
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
  CROSS JOIN (VALUES
    ('lab-routeros-vlan','RouterOS bridge-vlan lab','vlan','vlan','{routeros}','lab-routeros-vlan','${HASH_ROS}'),
    ('lab-routeros-vlan-rollback','RouterOS bridge-vlan rollback','vlan','vlan','{routeros}','lab-routeros-vlan-rollback','${HASH_ROS_RB}')
  ) AS p(slug, nome, ptype, cmd, plats, jt, hash)
 WHERE o.slug='awx-sc133'
ON CONFLICT (org_id, environment_id, slug, version) DO UPDATE
  SET content_hash = EXCLUDED.content_hash,
      homologation_status = 'homologado',
      awx_job_template_id = EXCLUDED.awx_job_template_id,
      active = true;

UPDATE automation_playbook AS pb
   SET rollback_playbook_id = rb.id
  FROM automation_playbook AS rb, organization AS o
 WHERE o.slug = 'awx-sc133'
   AND pb.org_id = o.id AND rb.org_id = o.id
   AND pb.environment_id = rb.environment_id
   AND pb.slug = 'lab-routeros-vlan' AND rb.slug = 'lab-routeros-vlan-rollback';
SQL

echo "== OpenBao KV sim-token =="
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao secrets enable -path=secret kv-v2 2>/dev/null || true
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao kv put -mount=secret awx-sc133/sim-token token="$AWX_LAB_SIM_TOKEN" >/dev/null

ROW=$("${PSQL[@]}" -tAc "
SELECT d.id || '|' || pb.id
FROM organization o
JOIN environment e ON e.org_id=o.id AND e.slug='lab'
JOIN device d ON d.org_id=o.id AND d.name='sim-routeros-vlan'
JOIN automation_playbook pb ON pb.org_id=o.id AND pb.slug='lab-routeros-vlan' AND pb.version=1
WHERE o.slug='awx-sc133';")
IFS='|' read -r DEV_ROS PB_ROS <<< "$ROW"
[[ -n "$DEV_ROS" && -n "$PB_ROS" ]] || { echo "seed incompleto: $ROW" >&2; exit 2; }

mkdir -p tests/e2e
cat > tests/e2e/.e2e-state.json <<EOF
{
  "adminLogin": "$ADMIN_LOGIN",
  "adminSecret": "$ADMIN_SECRET",
  "gestorLogin": "$GESTOR_LOGIN",
  "gestorSecret": "$GESTOR_SECRET",
  "playbookRouterOsId": "$PB_ROS",
  "deviceRouterOsId": "$DEV_ROS",
  "composeIsolated": true,
  "labClass": "lab_routeros_vlan",
  "inventoryName": "sim-routeros-vlan",
  "extraVars": {
    "vlan_id": 3001,
    "bridge": "bridge-lab",
    "tagged": ["ether2"],
    "untagged": [],
    "name": "lab-vlan-3001",
    "state": "present"
  }
}
EOF
chmod 600 tests/e2e/.e2e-state.json
export E2E_LAB_DEVICE_ROUTEROS="$DEV_ROS"

curl -sf -o /dev/null "$PLAYWRIGHT_BASE_URL/login" \
  || { echo "web isolado não responde em $PLAYWRIGHT_BASE_URL" >&2; exit 2; }

echo "== Playwright SC-133 (config awx-sc133) =="
pnpm exec playwright test --config=playwright.awx-sc133.config.ts --reporter=list
echo "PASSOU Playwright SC-133"

# Rollback catalogado opcional via Tower lab (sem segredo real — AWX_LAB_SIM_TOKEN).
if curl -sf -o /dev/null -H "Authorization: Bearer ${AWX_LAB_API_TOKEN}" \
     "${AWX_LAB_BASE}/api/v2/job_templates/lab-routeros-vlan-rollback/" 2>/dev/null; then
  echo "== Tower rollback catalogado (lab-routeros-vlan-rollback, state=absent) =="
  BODY=$(python3 -c "
import json, os
print(json.dumps({
  'extra_vars': {
    'vlan_id': 3001,
    'bridge': 'bridge-lab',
    'tagged': ['ether2'],
    'untagged': [],
    'name': 'lab-vlan-3001',
    'state': 'absent',
  },
  'credential_injection': {
    'auth_method': 'api_token',
    'secret': os.environ['AWX_LAB_SIM_TOKEN'],
  },
}))")
  AUTH=( -H "Authorization: Bearer ${AWX_LAB_API_TOKEN}" -H "content-type: application/json" )
  OUT=$(curl -fsS -X POST "${AUTH[@]}" -d "$BODY" \
    "${AWX_LAB_BASE}/api/v2/job_templates/lab-routeros-vlan-rollback/launch/" || true)
  if [[ -z "$OUT" ]]; then
    echo "AVISO: launch rollback catalogado falhou (stack/callback/sim) — Playwright já passou" >&2
  else
    JOB=$(echo "$OUT" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("id") or d.get("job") or "")')
    echo "  job=$JOB launched"
    if [[ -n "$JOB" ]]; then
      for _ in $(seq 1 60); do
        ST=$(curl -fsS "${AUTH[@]}" "${AWX_LAB_BASE}/api/v2/jobs/${JOB}/" \
          | python3 -c 'import sys,json; print(json.load(sys.stdin).get("status",""))' || true)
        case "$ST" in
          successful|sucesso) echo "  job=$JOB status=$ST"; break ;;
          failed|error|canceled) echo "AVISO: rollback job=$JOB status=$ST" >&2; break ;;
        esac
        sleep 2
      done
    fi
  fi
else
  echo "AVISO: Tower lab não responde em ${AWX_LAB_BASE} — skip rollback catalogado opcional"
fi

echo "PASSOU SC-133"
