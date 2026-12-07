# W8 HT — VM E2E + coverage focado scheduler · 2026-09-13

## A) Sync no disco da VM

| Arquivo | Resultado |
|---------|-----------|
| `planos-ui.tsx` | `text-neutral-500` = **0**; `text-neutral-400` = **12** |
| `automacao-timeout-w8.spec.ts` | teste `automation_execution_timeout.executar` nas L206–215 |

## B) E2E

| Item | Valor |
|------|-------|
| `BUILD_EXIT` | **1** |
| `E2E_EXIT` | **1** |
| Causa build | `ENOENT` `.next/server/pages-manifest.json` (build concorrente / `.next` inconsistente; load ~9–13) |
| Playwright | webServer sem build de produção — suíte **não** executou casos |
| color-contrast | **N/A** (sem HTML axe nesta corrida) |
| Logs | `/tmp/w8-ht-next-build.out`, `/tmp/w8-ht-e2e2.out` |

Obs.: outro `next build` (PID ~1138510 → `/tmp/w8-ht-e2e.out`) competiu no mesmo `.next`.

## Follow-up (mesma data) — FECHADO

- Builds órfãos encerrados; `.next` limpo.
- Unitário `tests/unit/scheduler-rotinas-coverage.spec.ts`.
- `coverage:gate` SERIAL: **COV_EXIT=0** — `lib/scheduler` **92,18%**.
- E2E exclusivo: **BUILD_EXIT=0**, **E2E_EXIT=0** — **8/8** (`/tmp/w8-ht-e2e-final.out`).
- a11y: `text-neutral-400` na cópia do piloto (contraste WCAG AA).

## C) Coverage focado (histórico — superseded pelo gate completo)

Comando: 4 specs (timeout-w8, expire, scheduler-lease, scheduler-crash).

| Item | Valor |
|------|-------|
| Testes | **4** files / **51** passed |
| `COV_EXIT` | **1** (thresholds vitest; esperado em recorte) |
| `lib/scheduler` lines | **88.06%** (< 90%) |
| `lease.ts` | **100%** (branch 87.5%; L153) |
| `runner.ts` | **83.33%** |
| Uncovered (relatório) | `...84-290,330-353` |
| L330–353 | `reentregarPendentes` |
| Log | `/tmp/w8-ht-sched-cov.out` |

Comparativo: coverage:gate anterior na VM tinha `lib/scheduler` **89.3%** / `runner` **85.05%**.
