#!/usr/bin/env bash
# D-6-11 · 10 idas + 4 rollbacks contra simuladores via Tower lab (API localhost).
# Tower lab NÃO expõe listagem /job_templates/ — IDs fixos do catálogo (ADR-0034).
set -euo pipefail

STATE_DIR="${NETOPS_AWX_W3_STATE_DIR:-/tmp/netops-awx-w3-validation}"
# shellcheck source=/dev/null
set -a; source "$STATE_DIR/.env"; set +a
BASE="http://127.0.0.1:28500"
AUTH=( -H "Authorization: Bearer $AWX_LAB_API_TOKEN" -H "content-type: application/json" )

vlan_jt=lab-iosxe-vlan
forti_jt=lab-fortios-fw-policy
roll_vlan=lab-iosxe-vlan-rollback
roll_forti=lab-fortios-fw-policy-rollback

for jt in "$vlan_jt" "$forti_jt" "$roll_vlan" "$roll_forti"; do
  curl -fsS "${AUTH[@]}" "$BASE/api/v2/job_templates/${jt}/" >/dev/null \
    || { echo "template ausente: $jt" >&2; exit 2; }
done

launch() {
  local jt="$1" label="$2" body="$3"
  echo "— launch $label jt=$jt"
  local out job st
  out=$(curl -fsS -X POST "${AUTH[@]}" -d "$body" "$BASE/api/v2/job_templates/${jt}/launch/")
  job=$(echo "$out" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("id") or d.get("job") or "")')
  [[ -n "$job" ]] || { echo "sem job id: $out" >&2; return 1; }
  for _ in $(seq 1 60); do
    st=$(curl -fsS "${AUTH[@]}" "$BASE/api/v2/jobs/${job}/" \
      | python3 -c 'import sys,json; print(json.load(sys.stdin).get("status",""))')
    case "$st" in
      successful|sucesso) echo "  job=$job status=$st"; return 0 ;;
      failed|error|canceled) echo "  job=$job status=$st"; return 1 ;;
    esac
    sleep 2
  done
  echo "timeout job=$job" >&2
  return 1
}

# Canal efêmero: chave `secret` (igual awx-client), NÃO `valor`.
BODY_VLAN=$(python3 -c "import json,os; print(json.dumps({'extra_vars':{'vlan_id':'10','name':'w3-vlan','state':'present'},'credential_injection':{'auth_method':'api_token','secret':os.environ['AWX_LAB_SIM_TOKEN']}}))")
BODY_FORTI=$(python3 -c "import json,os; print(json.dumps({'extra_vars':{'policyid':100,'srcintf':'port1','dstintf':'port2','srcaddr':'10.0.0.0/8','dstaddr':'192.168.1.0/24','service':'HTTPS','action':'accept'},'credential_injection':{'auth_method':'api_token','secret':os.environ['AWX_LAB_SIM_TOKEN']}}))")
BODY_VLAN_RB=$(python3 -c "import json,os; print(json.dumps({'extra_vars':{'vlan_id':'10','name':'w3-vlan','state':'absent'},'credential_injection':{'auth_method':'api_token','secret':os.environ['AWX_LAB_SIM_TOKEN']}}))")
BODY_FORTI_RB=$(python3 -c "import json,os; print(json.dumps({'extra_vars':{'policyid':100},'credential_injection':{'auth_method':'api_token','secret':os.environ['AWX_LAB_SIM_TOKEN']}}))")

ok=0
fail=0
echo "== 10 idas (5 VLAN + 5 Forti) =="
for i in $(seq 1 5); do
  if launch "$vlan_jt" "vlan-ida-$i" "$BODY_VLAN"; then ok=$((ok+1)); else fail=$((fail+1)); fi
  if launch "$forti_jt" "forti-ida-$i" "$BODY_FORTI"; then ok=$((ok+1)); else fail=$((fail+1)); fi
done

echo "== 4 rollbacks (2 VLAN + 2 Forti) =="
for i in 1 2; do
  if launch "$roll_vlan" "vlan-rb-$i" "$BODY_VLAN_RB"; then ok=$((ok+1)); else fail=$((fail+1)); fi
  if launch "$roll_forti" "forti-rb-$i" "$BODY_FORTI_RB"; then ok=$((ok+1)); else fail=$((fail+1)); fi
done

echo "D-6-11 resumo: ok=$ok fail=$fail (esperado 14 ok)"
[[ "$ok" -ge 14 && "$fail" -eq 0 ]] || exit 1
echo "PASSOU D-6-11"
