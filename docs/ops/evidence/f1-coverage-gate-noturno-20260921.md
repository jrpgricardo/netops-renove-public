# F1 — coverage:gate noturno (2026-09-21)

**VM:** `netops-integration` (.80)  
**Origem tip:** `lab-a` (.82) `main` local  
**Checkout:** `/opt/netops/worktrees/f1-coverage` @ `7ba2a3c`  
**Resultado:** **pass** (`EXIT:0`)

## Execução

| Item | Valor |
|------|--------|
| Tip sincronizado/testado .80 | `7ba2a3c11b0f16d46b256cbf200ea71e471e3c5d` |
| Tip .82 no início do sync | `7ba2a3c` (≥ esperado `e545d65`) |
| Match sync↔gate | **sim** |
| Sync | `git bundle` + `scp` BatchMode (sem push) |
| Comando | `pnpm --filter web coverage:gate` |
| Parallelismo | **não** simultâneo com E2E `.81` (D aguarda) |
| Janela UTC | `2026-09-21T03:23:41Z` → `2026-09-21T03:27:52Z` (~251s) |

## Resultado sanitizado

| Métrica | Valor |
|---------|--------|
| Exit | 0 |
| Pass/fail | **pass** |
| Test Files | 209 passed \| 2 skipped (211) |
| Tests | 2025 passed \| 33 skipped (2058) |
| All files (stmts) | ~79.67% (acima do piso global 70%) |

Pisos de módulo amostrados: `lib/scope` 100%; `lib/rbac` ≥90%; `lib/vault` ≥99%; `lib/devices` ≥90%; `lib/retention` ≥90%; `lib/identity` ≥90%; `lib/audit` ≥99%; `lib/alerting` ≥90%; `lib/scheduler` ≥90%; `lib/connectors` ≥90%.

Correção de código: **não necessária** (gate verde no tip sincronizado).

## Drift pós-gate (nota)

Após o gate verde, `main` em `.82` avançou além de `7ba2a3c` (inclui mudança em `apps/web` / CML readiness). Este stub cobre o tip testado (`7ba2a3c`); reexecução fica a cargo da próxima fatia se o tip integrado mudar de forma material.

## Proibido neste arquivo

Dumps de cobertura brutos, stacks completos, segredos, IPs além do inventário oficial, PEM/JWT.
