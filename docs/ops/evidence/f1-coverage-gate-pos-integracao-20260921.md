# F1 — coverage:gate pós-integração noturna (2026-09-21)

**VM:** `netops-integration` (.80)  
**Origem tip:** `lab-a` (.82) `main` local  
**Checkout:** `/opt/netops/worktrees/f1-coverage` @ `aeb063c`  
**Resultado:** **pass** (`EXIT:0`)

## Execução

| Item | Valor |
|------|--------|
| Tip sincronizado/testado .80 | `aeb063c770065f3441ea70c53ffaae396f8fbfbc` |
| Tip .82 no início do sync | `aeb063c` (≥ esperado `aeb063c`) |
| Coverage anterior | `7ba2a3c` (reexecução obrigatória pós web+worker) |
| Match sync↔gate | **sim** |
| Sync | `git bundle` + `scp` BatchMode (sem push) |
| Comando | `pnpm --filter web coverage:gate` (`NETOPS_VITEST_SERIAL=1`, `TESTCONTAINERS_RYUK_DISABLED=true`) |
| Parallelismo | **não** simultâneo com E2E `.81` (já encerrado) |
| Janela UTC | `2026-09-21T03:47:03Z` → `2026-09-21T04:07:39Z` (~1236s) |

## Resultado sanitizado

| Métrica | Valor |
|---------|--------|
| Exit | 0 |
| Pass/fail | **pass** |
| Test Files | 209 passed \| 2 skipped (211) |
| Tests | 2035 passed \| 33 skipped (2068) |
| All files (stmts) | ~79.76% (acima do piso global 70%) |

Pisos de módulo amostrados: `lib/scope` 100%; `lib/rbac` ≥90%; `lib/vault` ≥99%; `lib/devices` ≥90%; `lib/retention` ≥90%; `lib/identity` ≥90%; `lib/audit` ≥99%; `lib/alerting` ≥90%; `lib/scheduler` ≥90%; `lib/connectors` ≥90%.

Correção de código: **não necessária** (gate verde no tip sincronizado).

## Proibido neste arquivo

Dumps de cobertura brutos, stacks completos, segredos, IPs além do inventário oficial, PEM/JWT.
