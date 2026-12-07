# F1 — E2E/axe tip atual (2026-09-20 / 2026-09-21)

**VM:** `netops-e2e-lab` (.81)  
**Origem tip:** `lab-a` (.82) `main` local  
**Checkout:** `/opt/netops/worktrees/f1-e2e` @ `c470767`  
**Resultado:** **pass** (`EXIT:0`)

## Execução

| Item | Valor |
|------|--------|
| Tip .82 | `c470767e057c9c0047bb94ebc2dc6f44bd7314dc` |
| Tip testado .81 | `c470767e057c9c0047bb94ebc2dc6f44bd7314dc` |
| Match | **sim** |
| Sync | `git bundle` + `scp` BatchMode (sem push) |
| Pré-condição | coverage `.80` concluída (pass); sem `.85`/`.86`; sem AWX hardware; sem allowlist |
| Prepare | `TESTCONTAINERS_RYUK_DISABLED=true` · `pnpm exec tsx tests/e2e/prepare.ts` |
| Build | `.next/BUILD_ID` já presente (rebuild não necessário) |
| Comando | `pnpm exec playwright test tests/e2e/f1-readiness.spec.ts` |
| Outros specs F1 readiness | nenhum além de `f1-readiness.spec.ts` |
| Parallelismo | após coverage `.80` (não simultâneo) |
| Duração | ~12s (suite Playwright) |

## Resultado sanitizado

| Métrica | Valor |
|---------|--------|
| Exit | 0 |
| Pass/fail | **pass** |
| Tests | **1 passed** |
| Axe | incluso no spec (sem violações bloqueantes) |

Correção de código: **não necessária** (E2E/axe verde no tip integrado).

## Proibido neste arquivo

Segredos, `.e2e-state.json`, dumps, traces com PII, PEM/JWT, valores de cofre.
