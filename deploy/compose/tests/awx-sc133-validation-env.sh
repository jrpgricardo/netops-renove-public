#!/usr/bin/env bash
# Gera ambiente efêmero para validação isolada SC-133 (RouterOS VLAN simulador / T1240).
# Não toca deploy/compose/.env, awx-lab/.env legado nem o STATE_DIR do W3/SC-119.
#
# Audiences e tags de firewall são DISTINTAS do W3 — este script NÃO aplica nem
# remove nftables; as tags existem só para status/diagnóstico read-only.
#
# Overlays próprios: docker-compose.awx-sc133-validation.yml /
# docker-compose.awx-lab-sc133-validation.yml (interpolam NETOPS_AWX_SC133_STATE_DIR).
#
# Saída: NETOPS_AWX_SC133_STATE_DIR com .env, pki/ e claim-keys/
set -euo pipefail

COMPOSE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STATE_DIR="${NETOPS_AWX_SC133_STATE_DIR:-/tmp/netops-awx-sc133-routeros}"

rand_hex() { openssl rand -hex "${1:-16}"; }

mkdir -p "$STATE_DIR/pki" "$STATE_DIR/claim-keys"
chmod 700 "$STATE_DIR"

if [[ ! -f "$STATE_DIR/.env" ]]; then
  pg_pass="$(rand_hex 16)"
  app_pass="$(rand_hex 16)"
  admin_pass="$(rand_hex 16)"
  bao_root="$(rand_hex 16)"
  claim_aud="netops-awx-sc133-$(rand_hex 8)"
  awx_cb_aud="netops-awx-sc133-callback-$(rand_hex 6)"
  awx_tok="$(rand_hex 24)"
  sim_tok="$(rand_hex 24)"
  cat >"$STATE_DIR/.env" <<EOF
# Gerado em $(date -u +%Y-%m-%dT%H:%M:%SZ) — exclusivo netops-awx-sc133-routeros
# NÃO versionar. NÃO copiar de outro clone nem reutilizar .env do W3/SC-119.
NETOPS_AWX_SC133_STATE_DIR=$STATE_DIR
POSTGRES_PASSWORD=$pg_pass
APP_DB_PASSWORD=$app_pass
NETOPS_ADMIN_PASSWORD=$admin_pass
BAO_ROOT_TOKEN=$bao_root
BAO_APP_TOKEN=$bao_root
CLAIM_AUDIENCE=$claim_aud
AWX_CALLBACK_CLAIM_AUDIENCE=$awx_cb_aud
AWX_LAB_API_TOKEN=$awx_tok
AWX_LAB_SIM_TOKEN=$sim_tok
AWX_BASE_URL=http://awx-lab-api:8080
AWX_LAB_CALLBACK_URL=https://web:3443/api/internal/automacao/awx/callback
TRUSTED_PROXIES=
EOF
  chmod 600 "$STATE_DIR/.env"
fi

# shellcheck disable=SC1090
set -a
# shellcheck source=/dev/null
source "$STATE_DIR/.env"
set +a

# OpenBao dev: token app = root no isolado (mesmo padrão Inc3A / W3).
if [[ "${BAO_APP_TOKEN:-}" != "${BAO_ROOT_TOKEN:-}" ]]; then
  sed -i "s/^BAO_APP_TOKEN=.*/BAO_APP_TOKEN=${BAO_ROOT_TOKEN}/" "$STATE_DIR/.env"
  export BAO_APP_TOKEN="$BAO_ROOT_TOKEN"
fi

# Remove shim legado W3 se .env efêmero antigo ainda o tiver (overlays SC-133
# usam só NETOPS_AWX_SC133_STATE_DIR).
if grep -q '^NETOPS_AWX_W3_STATE_DIR=' "$STATE_DIR/.env"; then
  sed -i '/^NETOPS_AWX_W3_STATE_DIR=/d' "$STATE_DIR/.env"
fi
if ! grep -q '^NETOPS_AWX_SC133_STATE_DIR=' "$STATE_DIR/.env"; then
  echo "NETOPS_AWX_SC133_STATE_DIR=$STATE_DIR" >>"$STATE_DIR/.env"
fi

export NETOPS_AWX_SC133_STATE_DIR="$STATE_DIR"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-awx-sc133-routeros}"
export NETOPS_ENV_FILE="$STATE_DIR/.env"
export NETOPS_PKI_DIR="$STATE_DIR/pki"
export NETOPS_CLAIM_KEYS_DIR="$STATE_DIR/claim-keys"

# Subnets dos overlays SC-133 (lab 249 → edge 248). Tags distintas do W3 —
# NUNCA usadas por apply/remove neste fluxo (só diagnóstico read-only).
export NETOPS_AWX_LAB_NET="${NETOPS_AWX_LAB_NET:-172.31.249.0/24}"
export NETOPS_AWX_EDGE_NET="${NETOPS_AWX_EDGE_NET:-172.31.248.0/24}"
export NETOPS_AWX_FW_TAG_PERMITE="${NETOPS_AWX_FW_TAG_PERMITE:-netops-awxsc133-callback:permite}"
export NETOPS_AWX_FW_TAG_NEGA="${NETOPS_AWX_FW_TAG_NEGA:-netops-awxsc133-callback:nega}"

if [[ ! -f "$STATE_DIR/pki/ca.crt" ]]; then
  PKI_DIR="$STATE_DIR/pki" bash "$COMPOSE_DIR/pki/issue.sh"
fi
# Garante folha awx-lab (issue.sh idempotente).
PKI_DIR="$STATE_DIR/pki" bash "$COMPOSE_DIR/pki/issue.sh" >/dev/null
chmod a+r "$STATE_DIR/pki/worker.key" "$STATE_DIR/pki/app.key" "$STATE_DIR/pki/awx-lab.key" 2>/dev/null || true

echo "NETOPS_AWX_SC133_STATE_DIR=$STATE_DIR"
echo "COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"
echo "LAB_NET=$NETOPS_AWX_LAB_NET EDGE_NET=$NETOPS_AWX_EDGE_NET"
echo "FW_TAGS (diagnóstico only; sem apply): $NETOPS_AWX_FW_TAG_PERMITE / $NETOPS_AWX_FW_TAG_NEGA"
