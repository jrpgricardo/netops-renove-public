#!/usr/bin/env bash
# T1083 / SC-119 — Playwright contra Compose isolado (web :23000).
# Sem Testcontainers; seed administrativo no PG/OpenBao do projeto.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
STATE_DIR="${NETOPS_AWX_W3_STATE_DIR:-/tmp/netops-awx-w3-validation}"
COMPOSE_DIR="$REPO_ROOT/deploy/compose"
# shellcheck source=/dev/null
set -a; source "$STATE_DIR/.env"; set +a
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-awx-w3-validation}"
export NETOPS_AWX_LAB_E2E=1
export PLAYWRIGHT_BASE_URL="${PLAYWRIGHT_BASE_URL:-http://127.0.0.1:23000}"

COMPOSE_WEB=(
  docker compose --project-directory "$COMPOSE_DIR" --env-file "$STATE_DIR/.env"
  -f "$COMPOSE_DIR/docker-compose.yml" -f "$COMPOSE_DIR/docker-compose.awx-w3-validation.yml"
)
PSQL=( "${COMPOSE_WEB[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_boot -d netops )
OPENBAO_ID=$("${COMPOSE_WEB[@]}" ps -q openbao)
[[ -n "$OPENBAO_ID" ]] || { echo "openbao down" >&2; exit 2; }

HASH_VLAN=2362159f89d17a06b161cc80cf6b556a60aff863212175bf3b418f3ff2e15964
HASH_FORTI=7fe20a14ebc15f53ae3473ebaf0803dd1c7836fc67f2fddd0bed49648caf7531
HASH_VLAN_RB=2dcded6f1dc2392810b368dce5507826894019a78a84713cc31e9d6e0b6f5293
HASH_FORTI_RB=f277658990a69fd14af455729191d8aa2240f282ebcc8b5036c5ce16ae122ece

ADMIN_LOGIN=admin@awxw3.test
ADMIN_SECRET=administrador-do-e2e-1
GESTOR_LOGIN=gestor@awxw3.test
GESTOR_SECRET=gestor-do-e2e-automacao-1

cd "$REPO_ROOT/apps/web"

echo "== hash senhas (argon2id) =="
ADMIN_HASH=$(S="$ADMIN_SECRET" pnpm exec tsx -e 'import {hashPassword} from "./lib/auth/authenticate.ts"; hashPassword(process.env.S!).then((h)=>console.log(h))')
GESTOR_HASH=$(S="$GESTOR_SECRET" pnpm exec tsx -e 'import {hashPassword} from "./lib/auth/authenticate.ts"; hashPassword(process.env.S!).then((h)=>console.log(h))')
[[ -n "$ADMIN_HASH" && -n "$GESTOR_HASH" ]] || { echo "hash senha falhou" >&2; exit 2; }

echo "== seed tenant + catálogo lab =="
"${PSQL[@]}" <<SQL
INSERT INTO organization (name, slug) VALUES ('AWX W3 SC119','awxw3-sc119')
  ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name;
INSERT INTO environment (org_id, name, slug, kind)
  SELECT id, 'Lab', 'lab', 'laboratorio' FROM organization WHERE slug='awxw3-sc119'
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
 WHERE o.slug='awxw3-sc119'
   AND NOT EXISTS (
     SELECT 1 FROM user_membership m
      WHERE m.org_id=o.id AND m.environment_id=e.id AND m.user_id=u.id);

INSERT INTO user_membership (org_id, environment_id, user_id, role)
SELECT o.id, e.id, u.id, 'gestor'
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${GESTOR_LOGIN}'
 WHERE o.slug='awxw3-sc119'
   AND NOT EXISTS (
     SELECT 1 FROM user_membership m
      WHERE m.org_id=o.id AND m.environment_id=e.id AND m.user_id=u.id);

INSERT INTO credential (org_id, environment_id, alias, auth_method, vault_path, vault_version, owner_user_id)
SELECT o.id, e.id, 'sim-lab-token', 'api_token', 'awxw3/sc119/sim-token', 1, u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awxw3-sc119'
ON CONFLICT (environment_id, alias) DO UPDATE
  SET vault_path = EXCLUDED.vault_path, vault_version = EXCLUDED.vault_version, auth_method = EXCLUDED.auth_method;

INSERT INTO device (
  org_id, environment_id, name, management_address, management_port,
  vendor_id, platform_id, site, origin, inventory_state, validation_state,
  last_validated_at, credential_id
)
SELECT o.id, e.id, 'sim-iosxe-vlan', 'sim-iosxe-vlan', 8470,
       'cisco', 'ios-xe', 'LAB', 'manual', 'pending_reconciliation', 'validated',
       now(), c.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN credential c ON c.environment_id=e.id AND c.alias='sim-lab-token'
 WHERE o.slug='awxw3-sc119'
   AND NOT EXISTS (SELECT 1 FROM device d WHERE d.org_id=o.id AND d.name='sim-iosxe-vlan');

INSERT INTO device (
  org_id, environment_id, name, management_address, management_port,
  vendor_id, platform_id, site, origin, inventory_state, validation_state,
  last_validated_at, credential_id
)
SELECT o.id, e.id, 'sim-fortios-policy', 'sim-fortios-policy', 8480,
       'fortinet', 'fortios', 'LAB', 'manual', 'pending_reconciliation', 'validated',
       now(), c.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN credential c ON c.environment_id=e.id AND c.alias='sim-lab-token'
 WHERE o.slug='awxw3-sc119'
   AND NOT EXISTS (SELECT 1 FROM device d WHERE d.org_id=o.id AND d.name='sim-fortios-policy');

UPDATE device SET credential_id = c.id, validation_state='validated', management_address=d.name
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN credential c ON c.environment_id=e.id AND c.alias='sim-lab-token'
  JOIN device d ON d.org_id=o.id AND d.environment_id=e.id
 WHERE o.slug='awxw3-sc119' AND device.id = d.id;

INSERT INTO automation_inventory_binding
  (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
SELECT o.id, e.id, d.id, 'simulador_iosxe_vlan', 'sim-iosxe-vlan', u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN device d ON d.org_id=o.id AND d.name='sim-iosxe-vlan'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awxw3-sc119'
ON CONFLICT (org_id, environment_id, device_id, lab_class) DO UPDATE
  SET inventory_name = EXCLUDED.inventory_name, active = true;

INSERT INTO automation_inventory_binding
  (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
SELECT o.id, e.id, d.id, 'simulador_fortios_policy', 'sim-fortios-policy', u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN device d ON d.org_id=o.id AND d.name='sim-fortios-policy'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awxw3-sc119'
ON CONFLICT (org_id, environment_id, device_id, lab_class) DO UPDATE
  SET inventory_name = EXCLUDED.inventory_name, active = true;

INSERT INTO automation_device_backup_evidence
  (org_id, environment_id, device_id, captured_at, source)
SELECT o.id, e.id, d.id, now(), 'lab-seed'
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN device d ON d.org_id=o.id AND d.name IN ('sim-iosxe-vlan','sim-fortios-policy')
 WHERE o.slug='awxw3-sc119';

INSERT INTO automation_vendor_write_limit
  (org_id, environment_id, vendor, command_class, allowed, updated_by)
SELECT o.id, e.id, v.vendor, v.cmd, true, u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
  CROSS JOIN (VALUES ('cisco_ios_xe','vlan'), ('fortios','firewall_policy')) AS v(vendor, cmd)
 WHERE o.slug='awxw3-sc119'
ON CONFLICT (org_id, environment_id, vendor, command_class) DO UPDATE SET allowed = true;

INSERT INTO automation_change_window
  (org_id, environment_id, starts_at, ends_at, justification, risk_scope, created_by)
SELECT o.id, e.id, now() - interval '1 hour', now() + interval '12 hours',
       'Janela SC-119 W3', ARRAY['lab']::text[], u.id
  FROM organization o
  JOIN environment e ON e.org_id=o.id AND e.slug='lab'
  JOIN app_user u ON u.login='${ADMIN_LOGIN}'
 WHERE o.slug='awxw3-sc119'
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
 WHERE o.slug='awxw3-sc119'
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
    ('lab-iosxe-vlan','VLAN IOS-XE lab','vlan','vlan','{cisco_ios_xe}','lab-iosxe-vlan','${HASH_VLAN}'),
    ('lab-fortios-fw-policy','FortiOS policy lab','firewall_policy','firewall_policy','{fortios}','lab-fortios-fw-policy','${HASH_FORTI}'),
    ('lab-iosxe-vlan-rollback','VLAN rollback','vlan','vlan','{cisco_ios_xe}','lab-iosxe-vlan-rollback','${HASH_VLAN_RB}'),
    ('lab-fortios-fw-policy-rollback','FortiOS rollback','firewall_policy','firewall_policy','{fortios}','lab-fortios-fw-policy-rollback','${HASH_FORTI_RB}')
  ) AS p(slug, nome, ptype, cmd, plats, jt, hash)
 WHERE o.slug='awxw3-sc119'
ON CONFLICT (org_id, environment_id, slug, version) DO UPDATE
  SET content_hash = EXCLUDED.content_hash,
      homologation_status = 'homologado',
      awx_job_template_id = EXCLUDED.awx_job_template_id,
      active = true;

UPDATE automation_playbook AS pb
   SET rollback_playbook_id = rb.id
  FROM automation_playbook AS rb, organization AS o
 WHERE o.slug = 'awxw3-sc119'
   AND pb.org_id = o.id AND rb.org_id = o.id
   AND pb.environment_id = rb.environment_id
   AND pb.slug = 'lab-iosxe-vlan' AND rb.slug = 'lab-iosxe-vlan-rollback';

UPDATE automation_playbook AS pb
   SET rollback_playbook_id = rb.id
  FROM automation_playbook AS rb, organization AS o
 WHERE o.slug = 'awxw3-sc119'
   AND pb.org_id = o.id AND rb.org_id = o.id
   AND pb.environment_id = rb.environment_id
   AND pb.slug = 'lab-fortios-fw-policy' AND rb.slug = 'lab-fortios-fw-policy-rollback';
SQL

echo "== OpenBao KV sim-token =="
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao secrets enable -path=secret kv-v2 2>/dev/null || true
docker exec -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" "$OPENBAO_ID" \
  bao kv put -mount=secret awxw3/sc119/sim-token token="$AWX_LAB_SIM_TOKEN" >/dev/null

ROW=$("${PSQL[@]}" -tAc "
SELECT d_ios.id || '|' || d_forti.id || '|' || pb_v.id || '|' || pb_f.id
FROM organization o
JOIN environment e ON e.org_id=o.id AND e.slug='lab'
JOIN device d_ios ON d_ios.org_id=o.id AND d_ios.name='sim-iosxe-vlan'
JOIN device d_forti ON d_forti.org_id=o.id AND d_forti.name='sim-fortios-policy'
JOIN automation_playbook pb_v ON pb_v.org_id=o.id AND pb_v.slug='lab-iosxe-vlan' AND pb_v.version=1
JOIN automation_playbook pb_f ON pb_f.org_id=o.id AND pb_f.slug='lab-fortios-fw-policy' AND pb_f.version=1
WHERE o.slug='awxw3-sc119';")
IFS='|' read -r DEV_IOSXE DEV_FORTI PB_VLAN PB_FORTI <<< "$ROW"
[[ -n "$PB_VLAN" && -n "$PB_FORTI" ]] || { echo "seed incompleto: $ROW" >&2; exit 2; }

mkdir -p tests/e2e
cat > tests/e2e/.e2e-state.json <<EOF
{
  "adminLogin": "$ADMIN_LOGIN",
  "adminSecret": "$ADMIN_SECRET",
  "gestorLogin": "$GESTOR_LOGIN",
  "gestorSecret": "$GESTOR_SECRET",
  "playbookVlanId": "$PB_VLAN",
  "playbookFortiId": "$PB_FORTI",
  "deviceIosxeId": "$DEV_IOSXE",
  "deviceFortiosId": "$DEV_FORTI",
  "composeIsolated": true
}
EOF
chmod 600 tests/e2e/.e2e-state.json
export E2E_LAB_DEVICE_IOSXE="$DEV_IOSXE"
export E2E_LAB_DEVICE_FORTIOS="$DEV_FORTI"

curl -sf -o /dev/null "$PLAYWRIGHT_BASE_URL/login" \
  || { echo "web isolado não responde em $PLAYWRIGHT_BASE_URL" >&2; exit 2; }

echo "== Playwright SC-119 (config awx-w3) =="
pnpm exec playwright test --config=playwright.awx-w3.config.ts --reporter=list
echo "PASSOU SC-119"
