# RCA — `device-metrics` afterAll (2026-09-10) — fechado

## Veredicto

Cleanup lento = **`container.stop()` do PostgreSQL Testcontainers**, variável e legítimo sob pressão do Docker. Pools fecham em <120ms. Margem local `afterAll(..., 60_000)` justificada; sem `hookTimeout` global.

## Medições (VM, SERIAL, RYUK off, `NETOPS_HARNESS_STOP_TIMING=1`)

### Baseline (pools sequenciais)

| Run | app.end | owner | admin | container.stop | total |
|-----|--------:|------:|------:|---------------:|------:|
| 1 | 55 | 3 | 54 | 4026 | 4155 |
| 2 | 46 | 1 | 39 | 3531 | 3632 |
| 3 | 45 | 1 | 45 | 2165 | 2267 |
| 4 | 42 | 0 | 49 | 2278 | 2381 |
| 5 | 39 | 1 | 41 | 2216 | 2312 |

`DM_BASE_FAILS:0`

### Pós-correção (pools `Promise.all` + afterAll 60s)

| Run | pools.end | container.stop | total | exit |
|-----|----------:|---------------:|------:|-----:|
| 1 | 41 | 2518 | 2569 | 0 |
| 2 | 115 | 4929 | 5075 | 0 |
| 3 | 84 | 4128 | 4235 | 0 |
| 4 | 63 | 2660 | 2733 | 0 |
| 5 | 67 | 2199 | 2274 | 0 |

`DM_POST_FAILS:0`

## Diff

- `apps/web/tests/support/containers.ts` — timing opcional; `Promise.all` nos ends
- `apps/web/tests/integration/device-metrics.spec.ts` — `afterAll(..., 60_000)` + log total

## Comparação com automação

`automacao-isolation` / `automacao-rls` usam `afterAll(..., 600_000)` copiado do `beforeAll` — cleanup idêntico (~segundos). Nota no backlog; não alterado nesta RCA.

## Vazamentos

Sem evidência de handle/processo de domínio. Isolado: containers efêmeros sobem e descem por run. Sob coverage longo + RYUK off, o daemon pode atrasar `docker stop` além de 10s (falha histórica do hook).
