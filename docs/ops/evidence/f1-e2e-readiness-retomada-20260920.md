# F1 — E2E/axe readiness (retomada pós-reboot)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| vm | `netops-e2e-lab` (.81) |
| tip | `a8198f6` |
| comando | `pnpm exec playwright test tests/e2e/f1-readiness.spec.ts` |
| resultado | **pass** (1 passed) |
| stack | Testcontainers via `prepare.ts` (Compose host `.env` ausente nesta VM) |
| parallelismo | após coverage `.80` |

## Proibido

Segredos, `.e2e-state.json`, dumps, traces com PII.
