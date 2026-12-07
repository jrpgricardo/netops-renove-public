# F1 — Playwright/axe readiness (2026-09-21)

**VM:** `netops-e2e-lab` (.81)  
**Worktree:** `/opt/netops/worktrees/f1-e2e`  
**Tip:** `ce892cf` (`test(f1): reforçar readiness e fail-closed do nó IOS-XE`)  
**Resultado:** **pass** (`EXIT_E2E=0`) — 3/3

## Causa da falha anterior (sanitizada)

- Sync do tip **sem** rebuild de produção (`.next` de 2026-09-20).
- Bundle antigo do painel F1 **não** passava `temCredencialRo` → CML sem alias exibia `ready_to_configure`.
- API criava device com `credentialId: null` (correto); UI desatualizada mentia o estado.

## Correção operacional

1. `pnpm exec tsx tests/e2e/prepare.ts` (estado + Testcontainers).
2. `pnpm --filter web build` com `DATABASE_URL` / `BAO_*` do estado (sem eco de segredo).
3. `BUILD_ID` novo; bundle com `temCredencialRo` / `discoveryPartial`.
4. `pnpm exec playwright test tests/e2e/f1-readiness.spec.ts`.

## Execução

| Item | Valor |
|------|--------|
| START_UTC | 2026-09-21T18:24:24Z |
| END_UTC | 2026-09-21T18:24:57Z |
| BUILD_ID | `g3MlOP8goBdSh9C3SIzoM` |
| Spec | `apps/web/tests/e2e/f1-readiness.spec.ts` |
| Workers | 1 |
| Duração | ~20,1 s |

## Casos

| # | Caso | Resultado |
|---|------|-----------|
| 1 | Forti: painel, bloqueio escrita, axe, sem eco de segredo | pass |
| 2 | CML controller + IOS-XE: painéis distintos; CML sem alias → `awaiting_ro_credential`; axe | pass |
| 3 | RBAC/DOM: listagem sem Authorization | pass |

## Gates serializados

- `.82` gates locais → `.80` `coverage:gate` (tip `ce892cf`) → **este** E2E `.81`.
- Sem paralelismo `.80`/`.81`.
- Sem push; sem escrita em appliances; sem segredo nesta evidência.
