# F1 — coverage:gate IOS-XE ready (2026-09-21)

**VM:** `netops-integration` (.80)  
**Origem tip:** `lab-a` (.82) `main` local  
**Checkout:** `/opt/netops/worktrees/f1-coverage` @ `ce892cf`  
**Resultado:** **pass** (`EXIT:0`)

## Execução

| Item | Valor |
|------|--------|
| Tip sincronizado/testado .80 | `ce892cf45fdf8549a19f4c2267b3c1a4429ea2e2` |
| Tip .82 no sync | `ce892cf` (merge IOS-XE readiness) |
| Coverage anterior | `aeb063c` (pós-integração noturna) |
| Match sync↔gate | **sim** |
| Sync | `git bundle` + `scp` BatchMode (sem push) |
| Comando | `pnpm --filter web coverage:gate` (`NETOPS_VITEST_SERIAL=1`, `TESTCONTAINERS_RYUK_DISABLED=true`) |
| Parallelismo | **não** simultâneo com E2E `.81` (serializado após `.82` verde) |
| Janela UTC | `2026-09-21T17:55:53Z` → `2026-09-21T18:16:35Z` (~1243s) |

## Resultado sanitizado

| Métrica | Valor |
|---------|--------|
| Exit | 0 |
| Pass/fail | **pass** |
| Test Files | 209 passed \| 2 skipped (211) |
| Tests | 2039 passed \| 33 skipped (2072) |
| All files (stmts) | ~79.78% (acima do piso global 70%) |

Pisos de módulo amostrados: `lib/scope` 100%; `lib/rbac` ≥90%; `lib/vault` ≥99%; `lib/devices` ≥90% (`f1-readiness` ~99%); `lib/retention` ≥90%; `lib/identity` ≥90%; `lib/audit` ≥90%; `lib/alerting` ≥90%; `lib/scheduler` ≥90%; `lib/connectors` ≥90%.

Correção de código: **não necessária** (gate verde no tip sincronizado).

## Proibido neste arquivo

Dumps de cobertura brutos, stacks completos, segredos, IPs além do inventário oficial, PEM/JWT.
