#!/usr/bin/env bash
# T474 · Sincroniza o repositório para a VM Linux de validação sem apagar
# segredos locais, ambientes virtuais nem artefatos de build.
#
# Uso (a partir da raiz do repo, na VM macOS do agente):
#   bash deploy/scripts/sync-to-validation-vm.sh
#   bash deploy/scripts/sync-to-validation-vm.sh ubuntu@10.0.64.10:~/netops
#
# VM homologada atual (2026-09-11): ubuntu@10.0.64.10
# (IP anterior 10.0.2.10 permanece só em evidências históricas.)
#
# Nunca use `rsync --delete` sem este script: uma sincronização agressiva já
# apagou `deploy/compose/.env` e `.venv` na VM (T474).
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
DESTINO="${1:-ubuntu@10.0.64.10:~/netops}"

# Protege caminhos no DESTINO de exclusão mesmo com --delete.
# `P` = protect (rsync filter).
FILTROS=(
  --filter='P deploy/compose/.env'
  --filter='P deploy/compose/.env.*'
  # Lab AWX: .env efêmero sob awx-lab/ (não cobertos pelos filtros acima).
  --filter='P deploy/compose/awx-lab/.env'
  --filter='P deploy/compose/awx-lab/.env.*'
  --filter='P .venv/'
  --filter='P apps/worker/.venv/'
  --filter='P node_modules/'
  --filter='P **/node_modules/'
  --filter='P .next/'
  --filter='P coverage/'
  --filter='P apps/web/coverage/'
  --filter='P playwright-report/'
  --filter='P test-results/'
  --filter='P deploy/compose/pki/*.key'
  --filter='P deploy/compose/pki/*.crt'
  --filter='P deploy/compose/pki/ca.srl'
  --filter='P deploy/compose/pki/simulador.key'
  --filter='P deploy/compose/claim-keys/'
  --filter='P .ruff_cache/'
  --filter='P **/ruff_cache/'
  --filter='P .mypy_cache/'
  --filter='P **/mypy_cache/'
)

EXCLUDES=(
  --exclude '.git/'
  --exclude 'node_modules/'
  --exclude '.next/'
  --exclude '.venv/'
  --exclude 'venv/'
  --exclude '**/__pycache__/'
  --exclude '*.egg-info/'
  --exclude 'build/'
  --exclude 'dist/'
  --exclude '.ruff_cache/'
  --exclude '**/ruff_cache/'
  --exclude '.mypy_cache/'
  --exclude '**/mypy_cache/'
  --exclude 'coverage/'
  --exclude '.turbo/'
  --exclude 'playwright-report/'
  --exclude 'test-results/'
  --exclude 'deploy/compose/.env'
  --exclude 'deploy/compose/.env.local'
  --exclude 'deploy/compose/awx-lab/.env'
  --exclude 'deploy/compose/awx-lab/.env.local'
  --exclude '.DS_Store'
  --exclude '*.log'
  --exclude 'docs/performance-baseline-1a2.json'
)

echo "== sync → ${DESTINO} =="
echo "     origem: ${RAIZ}"
echo "     .env / .venv / node_modules / coverage / PKI preservados no destino"

rsync -az --delete \
  "${FILTROS[@]}" \
  "${EXCLUDES[@]}" \
  "${RAIZ}/" \
  "${DESTINO}/"

echo "     OK — destino atualizado; segredos e caches locais preservados"
