#!/bin/sh
# Repete só o T948 desta fatia: reprovar, cancelar rascunho e banner de conflito.
# Exige o build de produção (pnpm --filter web build) e o harness oficial de
# playwright.config.ts, que sobe Postgres e OpenBao efêmeros. Não sobe AWX.
set -eu
cd "$(CDPATH= cd -- "$(dirname "$0")" && pwd)/../.."
exec pnpm exec playwright test tests/e2e/automacao.spec.ts \
  -g "reprova com justificativa|cancela rascunho pela UI|banner de conflito bloqueante" \
  --reporter=list
