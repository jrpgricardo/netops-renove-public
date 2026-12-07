#!/usr/bin/env bash
# Gera ambiente efêmero para validação isolada Inc 3A (T533–T537).
# Não toca deploy/compose/.env nem volumes do stack legado.
#
# Saída: NETOPS_INC3A_STATE_DIR com .env, pki/ e claim-keys/
set -euo pipefail

COMPOSE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$COMPOSE_DIR/../.." && pwd)"
STATE_DIR="${NETOPS_INC3A_STATE_DIR:-/tmp/netops-inc3a-validation}"

rand_hex() { openssl rand -hex "${1:-16}"; }

mkdir -p "$STATE_DIR/pki" "$STATE_DIR/claim-keys"
chmod 700 "$STATE_DIR"

if [[ ! -f "$STATE_DIR/.env" ]]; then
  pg_pass="$(rand_hex 16)"
  app_pass="$(rand_hex 16)"
  admin_pass="$(rand_hex 16)"
  bao_root="$(rand_hex 16)"
  claim_aud="netops-inc3a-$(rand_hex 8)"
  cat >"$STATE_DIR/.env" <<EOF
# Gerado em $(date -u +%Y-%m-%dT%H:%M:%SZ) — exclusivo netops-inc3a-validation
NETOPS_INC3A_STATE_DIR=$STATE_DIR
POSTGRES_PASSWORD=$pg_pass
APP_DB_PASSWORD=$app_pass
NETOPS_ADMIN_PASSWORD=$admin_pass
BAO_ROOT_TOKEN=$bao_root
BAO_APP_TOKEN=$bao_root
CLAIM_AUDIENCE=$claim_aud
TRUSTED_PROXIES=
EOF
  chmod 600 "$STATE_DIR/.env"
fi

# shellcheck disable=SC1090
set -a
source "$STATE_DIR/.env"
set +a

# OpenBao dev não provisiona política para token app aleatório — usar root no isolado.
if [[ "${BAO_APP_TOKEN:-}" != "${BAO_ROOT_TOKEN:-}" ]]; then
  sed -i "s/^BAO_APP_TOKEN=.*/BAO_APP_TOKEN=${BAO_ROOT_TOKEN}/" "$STATE_DIR/.env"
  export BAO_APP_TOKEN="$BAO_ROOT_TOKEN"
fi

export NETOPS_INC3A_STATE_DIR="$STATE_DIR"

if [[ ! -f "$STATE_DIR/pki/ca.crt" ]]; then
  PKI_DIR="$STATE_DIR/pki" bash "$COMPOSE_DIR/pki/issue.sh"
fi

GATEWAY="${NETOPS_GATEWAY:-172.31.251.1}"
if [[ -f "$STATE_DIR/pki/simulador.crt" ]] && ! openssl x509 -in "$STATE_DIR/pki/simulador.crt" -noout -text 2>/dev/null | grep -q "$GATEWAY"; then
  rm -f "$STATE_DIR/pki/simulador.crt" "$STATE_DIR/pki/simulador.key"
fi
if [[ ! -f "$STATE_DIR/pki/simulador.crt" ]]; then
  rm -f "$STATE_DIR/pki/simulador.csr" "$STATE_DIR/pki/simulador.ext" 2>/dev/null || true
  (
    cd "$STATE_DIR/pki"
    openssl req -newkey rsa:2048 -sha256 -nodes \
      -keyout simulador.key -out simulador.csr \
      -subj "/O=NetOps/OU=Simulado/CN=nautobot-sim-inc3a" 2>/dev/null
    printf 'subjectAltName=DNS:nautobot-sim,IP:%s\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$GATEWAY" > simulador.ext
    openssl x509 -req -in simulador.csr -CA "$STATE_DIR/pki/ca.crt" -CAkey "$STATE_DIR/pki/ca.key" \
      -CAcreateserial -out simulador.crt -days 365 -sha256 -extfile simulador.ext
    rm -f simulador.csr simulador.ext
    chmod 644 simulador.crt simulador.key
  )
fi
chmod a+r "$STATE_DIR/pki/worker.key" "$STATE_DIR/pki/app.key" "$STATE_DIR/pki/simulador.key" 2>/dev/null || true

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-inc3a-validation}"
export NETOPS_INC3A_ISOLATED=1
export NETOPS_ENV_FILE="$STATE_DIR/.env"
export NETOPS_PKI_DIR="$STATE_DIR/pki"
export NETOPS_CLAIM_KEYS_DIR="$STATE_DIR/claim-keys"
export NETOPS_GATEWAY="${NETOPS_GATEWAY:-172.31.251.1}"
export NETOPS_NAUTOBOT_PORT="${NETOPS_NAUTOBOT_PORT:-28444}"
export NETOPS_WEB_PORT="${NETOPS_WEB_PORT:-13000}"
