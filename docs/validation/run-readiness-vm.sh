#!/usr/bin/env bash
# Bloco de prontidão — VM Linux. Compose ativo; sem down -v/prune.
set -uo pipefail

REPO="${REPO:-$HOME/netops}"
STAMP="$(date +%Y%m%d-%H%M%S)"
LOG="/tmp/netops-readiness-${STAMP}.log"
SUMMARY="/tmp/netops-readiness-${STAMP}-summary.txt"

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

echo "===== COMPOSE UP =====" | tee -a "$LOG"
cd "$REPO/deploy/compose"
docker compose up -d >>"$LOG" 2>&1
echo "RESULT compose_up exit=$? duration_s=0" | tee -a "$SUMMARY"
cd "$REPO"
docker ps --format '{{.Names}} {{.Status}}' >>"$LOG" 2>&1

run_gate integration env NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web test:integration
# Ryuk/Reaper falha no meio de suítes longas na VM. Ver apps/web/tests/support/README.md.
run_gate coverage env NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web coverage:gate
run_gate worker-build docker build --target test -f deploy/compose/worker.Dockerfile -t netops-worker-test .
run_gate worker-gates docker run --rm netops-worker-test ./gates.sh

export NETOPS_ALLOWLIST_FILE="$REPO/deploy/host-firewall/tests/allowlist-validacao-dispositivos.conf"
run_gate validar-dispositivo-2 deploy/compose/tests/validar-dispositivo-2.sh

# validar-dispositivo-2.sh derruba a sobreposição de simuladores no trap EXIT;
# test_isolation exige web/worker/postgres/openbao do Compose base.
echo "===== COMPOSE RESTORE (pós validar-dispositivo) =====" | tee -a "$LOG"
PKI_DIR="$REPO/deploy/compose/pki"
for f in ca.crt app.crt worker.crt; do
  if [[ -d "$PKI_DIR/$f" ]]; then
    echo "PKI: $f é diretório (mount Docker) — quarentena" | tee -a "$LOG"
    sudo mv "$PKI_DIR/$f" "$PKI_DIR/${f}.quarantine-$(date +%s)" 2>>"$LOG" || true
  fi
done
if [[ -d "$PKI_DIR/simulador.key" ]]; then
  sudo mv "$PKI_DIR/simulador.key" "$PKI_DIR/simulador.key.quarantine-$(date +%s)" 2>>"$LOG" || true
fi
if ! openssl verify -CAfile "$PKI_DIR/ca.crt" "$PKI_DIR/worker.crt" >/dev/null 2>&1; then
  echo "PKI: reemitindo folhas" | tee -a "$LOG"
  (cd "$PKI_DIR" && sudo ./issue.sh rotate) >>"$LOG" 2>&1 || true
fi
cd "$REPO/deploy/compose"
docker compose up -d --force-recreate web worker >>"$LOG" 2>&1
echo "RESULT compose_restore exit=$? duration_s=0" | tee -a "$SUMMARY"
cd "$REPO"
docker ps --format '{{.Names}} {{.Status}}' >>"$LOG" 2>&1
sleep 15

run_gate test_isolation sudo NETOPS_ALLOWLIST_FILE="$REPO/deploy/host-firewall/tests/allowlist-validacao.conf" deploy/host-firewall/tests/test_isolation.sh
run_gate gitleaks gitleaks dir . --no-banner

{
  echo "timestamp=$STAMP"
  echo "commit=$(git log -1 --oneline 2>/dev/null || echo unknown)"
  grep -E '^RESULT ' "$SUMMARY" || true
  grep -E 'Test Files|Tests |no leaks|All checks passed|Required test coverage|casos.*falha|0 falha' "$LOG" | tail -40
} > "/tmp/netops-readiness-${STAMP}-extract.txt"

echo "DONE summary=$SUMMARY extract=/tmp/netops-readiness-${STAMP}-extract.txt log=$LOG"
