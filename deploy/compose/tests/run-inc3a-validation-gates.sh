#!/usr/bin/env bash
# Orquestra validação isolada Inc 3A (T533–T537) na VM Linux.
#
# - Projeto Compose: netops-inc3a-validation (volumes/redes próprios)
# - .env efêmero em /tmp/netops-inc3a-validation
# - Não altera stack legado nem deploy/compose/.env
# - Limpeza final: compose down SEM -v (somente projeto isolado)
#
# Uso (na VM, após sync):
#   bash deploy/compose/tests/run-inc3a-validation-gates.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
TESTES="$(cd "$(dirname "$0")" && pwd)"
LOG="/tmp/netops-inc3a-gates-$(date +%Y%m%d-%H%M%S).log"
STATE_DIR="/tmp/netops-inc3a-validation"
export NETOPS_INC3A_STATE_DIR="$STATE_DIR"
export COMPOSE_PROJECT_NAME=netops-inc3a-validation

exec > >(tee -a "$LOG") 2>&1

titulo() { printf '\n== %s ==\n' "$*"; }
gate() {
  local nome="$1"; shift
  titulo "GATE: $nome"
  if "$@"; then
    echo "     PASSOU  $nome"
    return 0
  fi
  echo "     FALHOU  $nome"
  return 1
}

falhas=0
registrar_falha() { falhas=$((falhas + 1)); }

cd "$REPO_ROOT"

titulo "preparo isolado"
# Artefato efêmero de validações antigas — não pertence ao PKI versionado.
rm -f "$REPO_ROOT/deploy/compose/pki/simulador.key" \
  "$REPO_ROOT/deploy/compose/pki/simulador.crt" 2>/dev/null || true
if [[ -d "$STATE_DIR/pki" && ! -f "$STATE_DIR/pki/ca.crt" ]]; then
  rm -f "$STATE_DIR/pki"/simulador.* 2>/dev/null || true
fi
export NETOPS_INC3A_ISOLATED=1
# shellcheck source=inc3a-validation-env.sh
source "$TESTES/inc3a-validation-env.sh"
echo "     STATE_DIR=$STATE_DIR"
echo "     COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"
echo "     LOG=$LOG"

titulo "T533 validar-reconciliacao-nautobot.sh (isolado)"
if NETOPS_INC3A_ISOLATED=1 COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" \
  NETOPS_INC3A_STATE_DIR="$STATE_DIR" bash "$TESTES/validar-reconciliacao-nautobot.sh"; then
  echo "     PASSOU  T533"
else
  echo "     FALHOU  T533"
  registrar_falha
fi

titulo "T534 E2E reconciliacao.spec.ts"
cd "$REPO_ROOT/apps/web"
export TESTCONTAINERS_RYUK_DISABLED=true
if ! pnpm exec tsx tests/e2e/prepare.ts >>"$LOG" 2>&1; then
  echo "     FALHOU  prepare.ts E2E"
  registrar_falha
elif ! pnpm exec next build >>"$LOG" 2>&1; then
  echo "     FALHOU  next build (pré-requisito E2E)"
  registrar_falha
else
  if pnpm exec playwright test tests/e2e/reconciliacao.spec.ts --reporter=list >>"$LOG" 2>&1; then
    echo "     PASSOU  T534 E2E"
  else
    echo "     FALHOU  T534 E2E"
    registrar_falha
  fi
fi
cd "$REPO_ROOT"

titulo "gates web (serializados)"
for cmd in \
  "pnpm --filter web typecheck" \
  "pnpm --filter web lint" \
  "pnpm --filter web test:unit" \
  "pnpm --filter web test:contract" \
  "pnpm --filter web trace:check"; do
  if eval "$cmd" >>"$LOG" 2>&1; then
    echo "     PASSOU  $cmd"
  else
    echo "     FALHOU  $cmd"
    registrar_falha
  fi
done

titulo "test:integration (serial)"
if pnpm --filter web test:integration >>"$LOG" 2>&1; then
  echo "     PASSOU  test:integration"
else
  echo "     FALHOU  test:integration"
  registrar_falha
fi

titulo "coverage:gate (VM fresca, serial)"
if pnpm --filter web coverage:gate >>"$LOG" 2>&1; then
  echo "     PASSOU  coverage:gate"
else
  echo "     FALHOU  coverage:gate"
  registrar_falha
fi

titulo "worker gates (imagem test)"
WORKER_IMG=netops-worker-test-inc3a
if docker build -f deploy/compose/worker.Dockerfile --target test -t "$WORKER_IMG" . >>"$LOG" 2>&1; then
  if docker run --rm "$WORKER_IMG" ./gates.sh >>"$LOG" 2>&1; then
    echo "     PASSOU  worker gates"
  else
    echo "     FALHOU  worker gates"
    registrar_falha
  fi
else
  echo "     FALHOU  docker build worker test"
  registrar_falha
fi

titulo "gitleaks"
PROBE="$REPO_ROOT/.gitleaks-probe-inc3a.pem"
openssl genrsa -out "$PROBE" 2048 2>/dev/null
if gitleaks dir "$REPO_ROOT" --no-banner >>"$LOG" 2>&1; then
  echo "     FALHOU  gitleaks deveria detectar probe .gitleaks-probe-inc3a.pem"
  registrar_falha
else
  echo "     PASSOU  gitleaks detecta chave fora de artefato PKI"
fi
rm -f "$PROBE"
if ! gitleaks dir "$REPO_ROOT" --no-banner >>"$LOG" 2>&1; then
  echo "     FALHOU  gitleaks após remover probe"
  registrar_falha
else
  echo "     PASSOU  gitleaks limpo sem probe"
fi
if [[ -f deploy/compose/pki/simulador.key ]]; then
  echo "     FALHOU  deploy/compose/pki/simulador.key não deve existir no repo"
  registrar_falha
else
  echo "     PASSOU  simulador.key ausente do PKI versionado"
fi

titulo "limpeza projeto isolado (down sem -v)"
cd "$REPO_ROOT/deploy/compose"
COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME" docker compose \
  --env-file "$STATE_DIR/.env" \
  -f docker-compose.yml \
  -f docker-compose.testes.yml \
  -f docker-compose.reconciliacao-testes.yml \
  -f docker-compose.inc3a-validation.yml \
  down >>"$LOG" 2>&1 || true
sudo -n NETOPS_ALLOWLIST_FILE="$REPO_ROOT/deploy/host-firewall/tests/allowlist-validacao-inc3a.conf" \
  "$REPO_ROOT/deploy/host-firewall/netops-isolation.sh" remove >>"$LOG" 2>&1 || true
echo "     projeto isolado encerrado (volumes preservados em netops-inc3a-validation_*)"

printf '\n== %d falha(s) — log: %s ==\n' "$falhas" "$LOG"
exit "$falhas"
