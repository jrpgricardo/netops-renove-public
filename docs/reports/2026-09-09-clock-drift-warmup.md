# Relatório — warm-up mTLS `clock-drift` (2026-09-09)

## Objetivo

Correção mínima do flake `curl (35) Broken pipe` em `tests/integration/clock-drift.spec.ts`, aprovada pelo PM.

## Correção (escopo aprovado)

Warm-up de `/healthz` no `beforeAll` após `worker.start()`:

- reutiliza `consultar()` (mesmo certificado e contexto TLS da suíte);
- no máximo 3 tentativas com backoff `250 * tentativa` ms;
- exige campo `tempo` na resposta;
- `throw` explícito se não estabilizar;
- sem aumento de timeout global, skip ou redução de cobertura.

Arquivo: `apps/web/tests/integration/clock-drift.spec.ts` (linhas ~77–100).

## Revisão (subagentes)

| Papel | Veredicto |
|-------|-----------|
| Testes | OK — critérios do PM atendidos |
| Infra / Testcontainers | OK — correção mínima adequada; sem false-green material |

## Validação VM (`TESTCONTAINERS_RYUK_DISABLED=true`, `NETOPS_VITEST_SERIAL=1`)

### `clock-drift` isolado ×5

| Run | Exit | Notas |
|-----|------|--------|
| 1 | 0 | 7/7 |
| 2 | 0 | 7/7 — Broken pipe no warm-up, absorvido |
| 3 | 0 | 7/7 |
| 4 | 0 | 7/7 — Broken pipe no warm-up, absorvido |
| 5 | 0 | 7/7 |

**`CLOCK_5X_FAILS:0`** — evidências `/tmp/vm-clock-warmup-run{1..5}.out`.

### `coverage:gate`

- **Exit: 1** (~3h22; `/tmp/vm-coverage-gate-warmup.out`)
- `Test Files  1 failed | 163 passed (164)`
- `Tests  1576 passed | 5 skipped (1581)`
- **`clock-drift` dentro do gate: OK** (`✓ … 132504ms`)
- **Falha:** `device-metrics.spec.ts` — `afterAll` com timeout default 10s (`Hook timed out in 10000ms`)
- **Relacionada ao warm-up?** Não (suíte/container distintos)

### `/speckit.converge`

**Não executado** — gate não ficou verde.

## Achado colateral (fora do escopo warm-up)

Subagente de RCA sugeriu `afterAll(..., 60_000)` em `device-metrics.spec.ts` (padrão já usado em suítes de automação). Alteração local presente no working tree; **não revalidada** com novo `coverage:gate`.

## Git

Sem commit, merge ou push.
