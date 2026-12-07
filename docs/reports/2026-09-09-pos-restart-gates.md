# Relatório consolidado — validação pós-restart Docker (retomada)

Data: 2026-09-09 · Branch: `feature/inc41-hardening-producao-acesso`  
**Sem alteração de código · sem commit / merge / push · sem ações destrutivas.**

## Volumes (antes e depois)

| Volume | Antes | Depois |
|--------|-------|--------|
| `compose_pgdata` | presente (created 2026-08-29) | **idêntico** |
| `compose_redisdata` | presente (created 2026-08-31) | **idêntico** |
| `netops-inc3a-validation_pgdata` | presente | presente |
| `netops-inc3a-validation_redisdata` | presente | presente |
| OpenBao | Compose principal `-dev` **sem** volume nomeado (desenho) | inalterado |

Docker: **active** 29.7.2 · Compose stack: nenhum projeto up (esperado).

## Gates executados

| Gate | Resultado | Evidência |
|------|-----------|-----------|
| `pnpm --filter web test:integration` | **OK** — 105 files / 931 passed / 5 skipped (~1h52) | `/tmp/vm-resume-int.out` · `INT_EXIT:0` |
| `pnpm --filter web coverage:gate` | **FAIL** — 163 passed / **1 failed** (`clock-drift` curl Broken pipe); 1575 passed / 5 skipped (~2h32) | `/tmp/vm-resume-cov.out` · exit 1 |
| E2E Automação Corte A + axe | **OK** — **4/4** incl. dual-actor + `/aprovar` (~4,9 min) | `/tmp/vm-resume-e2e.out` · `E2E_EXIT:0` |
| Worker `docker run --rm netops-worker-test:latest ./gates.sh` | **OK** — 259 passed; cov 95,67%; connectors 91%; devices 98% | `/tmp/vm-resume-worker.out` · `WORKER_EXIT:0` |

### Detalhe coverage:gate

Única falha: `tests/integration/clock-drift.spec.ts` → `relógios em acordo: estado SINCRONIZADO` — `curl: (35) Send failure: Broken pipe` contra healthz mTLS do worker efêmero. **Flake operacional** (não regressão T863/T864). Gate encerrou com exit 1 antes de publicar tabela de pisos no rodapé; suíte restante verde.

## Convergência (`/speckit.converge`)

[Converge T863/T864 código](083022fd-036f-4bd5-bd3a-4ff92231f31b): **CONVERGED** nos 6 critérios (justificativa, preview canônico, E2E dois atores no código, T861 efêmero, sem AWX/LLM em `lib/automacao`, B-023/B-024).

## Pendências

1. **Reexecutar** `coverage:gate` (ou só `clock-drift.spec.ts`) para fechar o flake Broken pipe e obter rodapé de pisos `lib/automacao`/`lib/planos` nesta rodada.
2. OpenBao: sem volume persistente no Compose principal — esperado (`-dev`); PG/Redis preservados.
3. Órfãos Testcontainers (Ryuk off) continuam na VM — sem limpeza (não autorizada).

## Sugestão de commit (não executada)

```
fix(inc5): T863/T864 — justificativa, preview_hash, E2E dois atores

Padroniza justificativa; unifica preview; seed gestor; T861 efêmero;
B-023/B-024 no backlog. Validação VM: int 931, E2E 4/4, worker 259.
```
