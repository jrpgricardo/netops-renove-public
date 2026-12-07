# Coverage gate — campanha fila contínua (2026-09-25)

**VM:** `netops-integration` (`.80`) · worktree `/opt/netops/worktrees/f1-coverage`  
**Tip:** `56ea41c` (código; docs E1c `ae6ad86` não afetam coverage)  
**Comando:** `NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web coverage:gate`  
**Log:** `/tmp/netops-coverage-campanha-20260925.log` (host `.80`)

## Resultado

| Campo | Valor |
|-------|--------|
| Veredito | **PASS** |
| Test Files | **239 passed** · 2 skipped (241) |
| Stmts global | **81.12%** (≥ 70%) |
| Sync | git bundle `.82` → `.80` (sem push) |

Erros no log = falhas **injetadas** de teste (auditoria/copiloto), não regressão.

**Próximo NOW-OPS:** E2E/axe em `.81` (serializado; sem paralelo com coverage).
