# F1 — coverage:gate tip atual (2026-09-20 / 2026-09-21)

**VM:** `netops-integration` (.80)  
**Origem tip:** `lab-a` (.82) `main` local  
**Checkout:** `/opt/netops/worktrees/f1-coverage` @ `b3671e4`  
**Resultado:** **pass** (`EXIT:0`)

## Execução

| Item | Valor |
|------|--------|
| Tip .82 | `b3671e46a27799b62d4b846f78a3e4cdab3016b1` |
| Tip testado .80 | `b3671e46a27799b62d4b846f78a3e4cdab3016b1` |
| Match | **sim** |
| Sync | `git bundle` + `scp` BatchMode (sem push) |
| Comando | `pnpm --filter web coverage:gate` |
| Parallelismo | **não** simultâneo com E2E `.81` |
| Duração | ~250s |

## Resultado sanitizado

| Métrica | Valor |
|---------|--------|
| Exit | 0 |
| Pass/fail | **pass** |
| Test Files | 209 passed \| 2 skipped (211) |
| Tests | 2025 passed \| 33 skipped (2058) |
| All files (stmts) | ~79.7% (acima do piso global 70%) |

Pisos de módulo amostrados no relatório: `lib/scope` 100%; `lib/rbac` ≥90%; `lib/vault` ≥99%; `lib/devices` ≥90%; `lib/retention` ≥90%; `lib/identity` ≥90%.

Correção de código: **não necessária** (gate verde no tip integrado).

Durante a execução (~4 min), `main` em `.82` avançou com 3 commits **somente documentação** (`c8bed46`…`53bb08f`); nenhum arquivo de `apps/` ou `lib/` mudou — reexecução do gate não foi necessária.

## Proibido neste arquivo

Dumps de cobertura brutos, stacks completos, segredos, IPs além do inventário oficial, PEM/JWT.
