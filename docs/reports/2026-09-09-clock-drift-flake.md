# Relatório — flake `clock-drift` (investigação, sem alteração de código)

Data: 2026-09-09 · VM `ubuntu@10.0.2.10` · Env: `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true`  
**Sem alteração de código · sem coverage:gate nesta rodada · sem commit.**

## Execuções isoladas (3×)

| Run | Resultado | Evidência |
|-----|-----------|-----------|
| 1 | **7/7 passed** (~184 s) | `/tmp/vm-clock-drift-run1.out` · `CLOCK_EXIT_1:0` |
| 2 | **1 failed / 6 passed** | `/tmp/vm-clock-drift-run2.out` · `CLOCK_EXIT_2:1` |
| 3 | **7/7 passed** (~179 s) | `/tmp/vm-clock-drift-run3.out` · `CLOCK_EXIT_3:0` |

**coverage:gate não reexecutado** — critério era 3/3 verdes.

### Falha run 2 (sanitizado)

- Teste: `relógios em acordo: estado SINCRONIZADO` (`clock-drift.spec.ts:83`)
- Comando: `curl -sS --max-time 10 --cacert <tmpdir>/ca.crt --insecure --cert <tmpdir>/cliente.crt --key <tmpdir>/cliente.key -H x-request-time:<epoch> https://localhost:<mapped>/healthz`
- Erro: `curl: (35) Send failure: Broken pipe`
- **Mesma suíte, testes seguintes que também chamam `consultar()` passaram** (deriva 90 s, campos, etc.)

## Causa raiz (RCA)

1. `beforeAll` considera o worker pronto via `Wait.forLogMessage(/Uvicorn running|Application startup complete/i)` (`clock-drift.spec.ts:72–73`), não via handshake mTLS em `/healthz`.
2. O primeiro `consultar()` (primeiro `it`) pode encontrar a porta mapeada ainda instável no handshake TLS → curl 35 Broken pipe.
3. Chamadas seguintes no mesmo processo/container funcionam → flake **não** é lógica de deriva nem cobertura; é **prontidão incompleta** do canal mTLS.

Reproduzível sob carga/saturação Docker da VM; isolado ainda falha ~1/3.

Subagentes: [Analisar teste clock-drift](5d62a9ad-417d-47f4-bd44-7e7bb3f3faf9), [Infra clock-drift VM](5bc1f51e-163f-4b0a-ae2b-a24d23df8aec).

RCA ampliada (checklist de evidências / padrões RYUK·SERIAL): `docs/reports/2026-09-09-clock-drift-flake-rca.md`.

## Correção mínima proposta (não aplicada)

Em `beforeAll`, **após** `.start()`, fazer warm-up limitado de `/healthz` com o mesmo cliente mTLS (`consultar` ou equivalente), com retries curtos e orçados (ex.: até N tentativas / poucos segundos totais) até resposta JSON válida **ou** falha explícita se esgotar.

- Não aumenta timeout cego dos `it`.
- Não pula testes nem reduz cobertura.
- Alinha a prontidão ao que o teste realmente precisa (TLS + healthz).
- Alternativa aceitável: um único retry em `consultar` só para `curl: (35)` / EPIPE — menos preferível que warm-up no `beforeAll`.

## Convergência

`/speckit.converge` **não executado** — coverage não ficou verde nesta etapa.

## Próximo passo (PM)

Autorizar a correção mínima de warm-up/`beforeAll`; depois reexecutar 3× `clock-drift` e, se 3/3, `coverage:gate` com `TESTCONTAINERS_RYUK_DISABLED=true`.
