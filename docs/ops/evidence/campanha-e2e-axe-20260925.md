# E2E/axe — campanha fila contínua (2026-09-25)

**VM:** `netops-e2e-lab` (`.81`) · worktree `/opt/netops/worktrees/f1-e2e`  
**Tip:** `ae6ad86` (+ evidência coverage `9cf455a` no tip `.82`)  
**Pré-condição:** `pnpm --filter web build` com `DATABASE_URL`/`BAO_*` stub → `.next/BUILD_ID` fresco  
**Comando:** `NETOPS_E2E_LOGIN_RATE_LIMIT=500 TESTCONTAINERS_RYUK_DISABLED=true pnpm exec playwright test --reporter=list`  
**Log:** `/tmp/netops-e2e-campanha-20260925.log` (host `.81`)

## Resultado

| Campo | Valor |
|-------|--------|
| Veredito | **PASS** |
| Tests | **31 passed** · **11 skipped** |
| Duração | ~2.5 min |
| Sync | git bundle `.82` → `.81` (sem push) |

F1 readiness CML/Forti/IOS-XE + axe verdes. Skips = specs AWX lab SC-119/SC-133 (flag/ambiente).

**Coverage `.80`:** PASS · `docs/ops/evidence/campanha-coverage-gate-20260925.md`
