# Relatório — stop órfãos + gates sob carga baixa (2026-09-11)

**Sem commit / merge / push.** Sem `docker rm`, prune, `down`, `down -v` ou restart do Docker.

Autorização: parar somente os 6 containers órfãos de teste identificados; preservar volumes e stack persistente.

## 1. Containers órfãos parados (`docker stop` apenas)

Todos com `org.testcontainers=true`, sem labels Compose. Imagens: 5× `postgres:16-alpine` + 1× `openbao/openbao:2.0`.

| ID (curto) | Nome | Imagem | Session (label) |
|------------|------|--------|-----------------|
| 6db820b12683 | gallant_bose | postgres:16-alpine | 5a93f73eefa9 |
| 1be363057e85 | friendly_zhukovsky | postgres:16-alpine | d0bf222cfbcb |
| 3d2b616e4c28 | competent_kepler | postgres:16-alpine | 31b13da93635 |
| c58c834fd822 | vibrant_ganguly | postgres:16-alpine | e9d9fe11f7b7 |
| 4cce6a16334e | hardcore_panini | openbao/openbao:2.0 | 2f54fa8c16a7 |
| d816226b7725 | frosty_tesla | postgres:16-alpine | 8bbd35b8b264 |

Pós-stop (antes dos gates): **0 containers running** daqueles 6; status `Exited (0)`.

## 2. Persistentes preservados

Volumes intactos (inspect OK):

- `compose_pgdata` (created 2026-08-29)
- `compose_redisdata` (created 2026-08-31)
- `netops-inc3a-validation_pgdata` (created 2026-09-02)
- `netops-inc3a-validation_redisdata` (created 2026-09-02)

Nenhum `rm` / prune / `down -v`. PostgreSQL/Redis/OpenBao/web/worker do Compose persistente **não** foram alvos do stop.

## 3. Carga baixa (critério aprovado)

- `nproc=2` → load1 ≤ **1,5** e load5 ≤ **2**
- Atingido ~05:09 UTC (`LOW_LOAD_OK`, load ~0,11 / 1,89)

## 4. audit-latency ×5 (serial, RYUK off)

Limite p95 ≤ **500 ms** preservado (sem ADR).

| Run | p95 | Exit |
|-----|-----|------|
| 1 | 332,2 ms | 0 |
| 2 | 255,9 ms | 0 |
| 3 | 267,2 ms | 0 |
| 4 | 275,8 ms | 0 |
| 5 | 382,1 ms | 0 |

**Falhas: 0.** Logs VM: `/tmp/vm-audit-lat-run{1..5}.out`.

## 5. coverage:gate (serializado)

- Log: `/tmp/vm-coverage-pos-stop.out`
- Início ~05:29 UTC · fim ~08:06 UTC
- **COVERAGE_EXIT:0**
- Test Files **165 passed (165)** · Tests **1629 passed | 5 skipped**
- All files ~**82,18%** stmts · `lib/automacao` **100%** stmts
- audit-latency dentro do coverage: p95 **410,9 ms** (≤500)

## 6. Integração pós-fix

- Log: `/tmp/vm-integ-pos-stop.out`
- Início ~08:08 UTC · fim ~11:08 UTC
- Env: `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true`
- **INTEG_EXIT:0**
- Test Files **105 passed (105)** · Tests **931 passed | 5 skipped**

(Nota: log de `EnvelopeInvalidoError` em `copilot-envelope-invalid.spec.ts` é esperado pelo caso de teste.)

## 7. Convergência

`specs/0042-automacao-governada-corte-a/tasks.md`: **0** itens `- [ ]` abertos → **CONVERGED**.

## 8. Pós-gates (estado VM)

- Volumes listados na §2 ainda presentes
- Os 6 órfãos autorizados permanecem `Exited` (não removidos)
- Podem existir containers Testcontainers **novos** da suíte de integração ainda `Up`/`Exited` — fora do escopo do stop autorizado; não foram podados

## 9. Pendências / não feitos

- **Commit / merge / push:** não executados (conforme ordem)
- Sugestão de commits (quando autorizado), sem executar:

```
fix(test): T215 24x7 timeout 120s; provision-demo-org via node --import tsx
feat(inc5): B-023/B-024; expire 15min
docs(inc5): runbook + reports Corte A
fix(test): harness stop/pools; device-metrics afterAll; clock-drift warm-up
```
