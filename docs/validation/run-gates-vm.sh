#!/usr/bin/env bash
# Runner de gates noturnos — VM Linux. Gera resumo sanitizado em docs/validation/.
# Não versionar logs brutos; apenas o resumo JSON/markdown produzido localmente.
set -uo pipefail

REPO="${REPO:-$HOME/netops}"
STAMP="$(date +%Y%m%d-%H%M%S)"
LOG="/tmp/netops-gates-night-${STAMP}.log"
SUMMARY="/tmp/netops-gates-night-${STAMP}-summary.txt"

cd "$REPO" || exit 1

run_gate() {
  local name="$1"
  shift
  echo "===== GATE: $name =====" | tee -a "$LOG"
  local start end rc dur
  start=$(date +%s)
  if "$@" >>"$LOG" 2>&1; then rc=0; else rc=$?; fi
  end=$(date +%s)
  dur=$((end - start))
  echo "RESULT $name exit=$rc duration_s=$dur" | tee -a "$SUMMARY"
}

run_gate gitleaks gitleaks dir . --no-banner
run_gate typecheck pnpm --filter web typecheck
run_gate lint pnpm --filter web lint
run_gate unit pnpm --filter web test:unit
run_gate contract pnpm --filter web test:contract
run_gate integration env NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web test:integration
run_gate trace pnpm --filter web trace:check
# Ryuk/Reaper falha no meio de suítes longas na VM (mesmo custo do túnel SSH:
# afterAll ainda encerra os contêineres). Ver apps/web/tests/support/README.md.
run_gate coverage env NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web coverage:gate

cd "$REPO"
run_gate worker-build docker build --target test -f deploy/compose/worker.Dockerfile -t netops-worker-test .
run_gate worker-gates docker run --rm netops-worker-test ./gates.sh

export NETOPS_ALLOWLIST_FILE="$REPO/deploy/host-firewall/tests/allowlist-validacao-dispositivos.conf"
run_gate validar-dispositivo-2 deploy/compose/tests/validar-dispositivo-2.sh

echo "===== COMPOSE RESTORE (pós validar-dispositivo) =====" | tee -a "$LOG"
PKI_DIR="$REPO/deploy/compose/pki"
for f in ca.crt app.crt worker.crt; do
  if [[ -d "$PKI_DIR/$f" ]]; then
    sudo mv "$PKI_DIR/$f" "$PKI_DIR/${f}.quarantine-$(date +%s)" 2>>"$LOG" || true
  fi
done
if ! openssl verify -CAfile "$PKI_DIR/ca.crt" "$PKI_DIR/worker.crt" >/dev/null 2>&1; then
  (cd "$PKI_DIR" && sudo ./issue.sh rotate) >>"$LOG" 2>&1 || true
fi
cd "$REPO/deploy/compose"
docker compose up -d --force-recreate web worker >>"$LOG" 2>&1
cd "$REPO"
sleep 15

run_gate test_isolation sudo NETOPS_ALLOWLIST_FILE="$REPO/deploy/host-firewall/tests/allowlist-validacao.conf" deploy/host-firewall/tests/test_isolation.sh

# Extrair contagens sanitizadas (sem paths sensíveis)
{
  echo "timestamp=$STAMP"
  echo "commit=$(git log -1 --oneline 2>/dev/null || echo unknown)"
  grep -E '^RESULT ' "$SUMMARY" || true
  grep -E 'Test Files|Tests |no leaks|All checks passed|Required test coverage|casos.*falha' "$LOG" | tail -30
} > "/tmp/netops-gates-night-${STAMP}-extract.txt"

echo "DONE summary=$SUMMARY extract=/tmp/netops-gates-night-${STAMP}-extract.txt log=$LOG"
