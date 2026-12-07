# Relatório — carga baixa + audit-latency ×5 (2026-09-11) · BLOQUEADO

**Sem commit / merge / push.** Sem prune / down -v / reset / clean / W5 / W6.

## 1. Carga da VM (antes de qualquer gate)

| Métrica | Valor observado |
|---------|-----------------|
| nproc | **2** |
| load 1/5/15 | **~10–13 / ~11 / ~11** (estável >90 min) |
| Mem | 3,3 Gi total · **~2,5–2,6 Gi available** |
| Disco `/` | 87G · **83%** (15G livres) |
| Containers running | **6** (5× `postgres:16-alpine` + 1× OpenBao) |
| Containers all | **101** (maioria stopped — RYUK off) |
| Docker info | responsivo (<10s) |
| Vitest/coverage | **não** em execução |

Critério de “carga baixa” (subagente [Critérios carga baixa](83547c58-76bf-4cd1-a127-6c68016e38f2)): load1 ≤ 0,75×nproc (**≤1,5**) e load5 ≤ nproc (**≤2**).

**Poll 90×1 min:** nunca atingiu o verde (`LOW_LOAD_TIMEOUT` às 02:57 UTC). CPU amostrada: **0% idle**, ~65% system, picos de `runc` (healthcheck/`docker exec`).

## 2. Fixes confirmados no tree (pré-requisito coverage)

| Fix | Status |
|-----|--------|
| `node --import tsx` em `provision-demo-org.spec.ts` | **presente** |
| T215 `24x7` timeout local `120_000` | **presente** |

## 3. audit-latency ×5

**Não executado.** Motivo: requisito explícito de **carga baixa**; load1 ~5–6× nproc invalidaria o veredito p95≤500 (evidência prévia: p95 539 sob pressão). Limite **não** alterado; ADR **não** aberto.

## 4–5. coverage:gate / integration

**Não executados** (dependem do passo 3 / carga baixa).

## RCA — load crônico sem suíte

Subagente [RCA load crônico](9a64ba4f-4512-4a23-832a-ee1d9409f187):

1. Com 2 CPUs, load ~11 = fila ~5× — não é “idle”.
2. Pressão típica: **Docker + 100+ containers/volumes órfãos (RYUK off)** + healthchecks/`runc` nos 5 Postgres vivos.
3. MemAvailable ok **não** contradiz load alto (padrão I/O/syscall, não OOM).
4. `audit-latency` p95≤500 **não é confiável** neste estado.

## Decisão necessária (PM)

Para destravar sem violar as regras desta sessão, escolha **uma** autorização explícita:

1. **Parar** (não prune) os 6 containers de teste órfãos (`docker stop` nos IDs listados) e aguardar load cair; **ou**
2. Autorizar **`sudo systemctl restart docker`** (como em 2026-09-09 — volumes nomeados preservados; órfãos efêmeros somem); **ou**
3. Aceitar medição de audit-latency **sob carga elevada** (resultado pode falhar p95; não afrouxa o limite).

Sem uma dessas, o protocolo correto é **parar aqui**.

## Commits sugeridos (ainda não feitos — inalterados)

```
fix(test): T215 24x7 timeout 120s; provision-demo-org via node --import tsx
feat(inc5): B-023/B-024; expire 15min
docs(inc5): runbook + relatórios Corte A
fix(test): harness stop/pools; device-metrics afterAll; clock-drift warm-up
```
