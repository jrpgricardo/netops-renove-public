#!/usr/bin/env bash
# T631 · Gates de validação Copiloto (Incremento 4) — VM Linux, mock LLM.
#
# Sem equipamento real, sem provedor LLM externo. Integração via Testcontainers.
#
# Uso (na VM, após sync):
#   bash deploy/compose/tests/run-copilot-validation-gates.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
LOG="/tmp/netops-copilot-gates-$(date +%Y%m%d-%H%M%S).log"

exec > >(tee -a "$LOG") 2>&1

titulo() { printf '\n== %s ==\n' "$*"; }

cd "$REPO_ROOT"
export NETOPS_VITEST_SERIAL=1
# Reaper falha no meio de suítes Testcontainers na VM. Ver apps/web/tests/support/README.md.
export TESTCONTAINERS_RYUK_DISABLED=true

titulo "copilot integração (mock LLM)"
(
  cd "$REPO_ROOT/apps/web"
  shopt -s nullglob
  copilot_specs=(tests/integration/copilot-*.spec.ts)
  shopt -u nullglob
  if [[ ${#copilot_specs[@]} -eq 0 ]]; then
    echo "ERRO: nenhum teste encontrado em tests/integration/copilot-*.spec.ts (cwd: apps/web)" >&2
    exit 1
  fi
  pnpm exec vitest run "${copilot_specs[@]}"
)

titulo "concluído"
echo "Log: $LOG"
