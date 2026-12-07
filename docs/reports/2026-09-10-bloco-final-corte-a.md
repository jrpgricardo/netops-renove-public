# Relatório consolidado — retomada gates VM · bloco final Corte A (2026-09-10)

Branch: `feature/inc41-hardening-producao-acesso` · **Sem commit / merge / push**

---

## Resumo executivo

| Gate | Resultado |
|------|-----------|
| Sync oficial | OK |
| `test:integration` | **EXIT 1** — 104 passed / 1 failed (T215 `24x7` timeout 60s sob carga); Corte A OK; retry isolado **18/18 OK** (~47s) |
| `coverage:gate` | **EXIT 1** — 124 files OK / 41 suites falharam (hooks sob load ~15–17); **2 testes** falhos: `audit-latency` p95 539>500; `provision-demo-org` (tsx/esm×Node22). Corte A: isolation/rls/device-metrics/clock-drift **OK** |
| E2E automação | **4/4 OK** (~10,3 min) |
| Worker `gates.sh` | **EXIT 0** — 259 passed · cov 95,67% · connectors 91% · devices 98% |
| Locais (Mac) | lint / contract 242 / trace OK |
| `/speckit.converge` | **CONVERGED** (0 tasks `[ ]`; B-023/B-024/expire/código presentes) |

---

## Evidências VM

| Artefato | Path |
|----------|------|
| Integração | `/tmp/vm-integ-bloco-final.out` · `INTEG_EXIT:1` |
| Retry convergencia | `/tmp/vm-convergencia-retry.out` · `CONVERG_EXIT:0` |
| Coverage | `/tmp/vm-coverage-bloco-final.out` · `COVERAGE_EXIT:1` (~5h11) |
| E2E | `/tmp/vm-e2e-bloco-final.out` · `E2E_EXIT:0` |
| Worker | `/tmp/vm-worker-bloco-final.out` · `WORKER_EXIT:0` |

### Corte A dentro dos gates

- `automacao-isolation` ✓ · `automacao-rls` ✓ · `device-metrics` ✓ · `clock-drift` ✓
- E2E: a11y + fluxo + dual-actor + rascunho ✓

---

## Correções aplicadas nesta retomada

1. **T215 `24x7`**: timeout local `120_000` (evidência: isolado ~47s; suite longa estourava 60s).
2. **`provision-demo-org`**: `node --import tsx` (não `tsx/esm` — ERR_REQUIRE_CYCLE_MODULE no Node 22 Linux; não CLI IPC). Validado **3× Mac + 3× VM** após sync.

---

## Falhas ambientais (não regressão Corte A)

| Falha | Natureza |
|-------|----------|
| Integração T215 timeout | Flake carga; corrigido timeout local |
| Coverage: ~40 suites `Hook timed out` | Docker/Testcontainers sob load 15–17 + RYUK off; testes skipped em massa |
| `audit-latency` p95 539>500 | FR-048 sob pressão — **não** afrouxar limite; registrar ADR se recorrente |
| `provision-demo-org` no coverage | Causa Node22+`tsx/esm`; fix pós-coverage |

---

## `/speckit.converge`

- Feature dir: `specs/0042-automacao-governada-corte-a`
- Tasks abertas: **0**
- Veredito: **CONVERGED** (implementação B-023/B-024/expire 15min presente; sem append)

Checklist de evidências: [Checklist evidências gates](b5d0a951-4889-4df6-aff9-14397356b176)

---

## Commits sugeridos (não executados)

```
fix(test): T215 24x7 timeout 120s; provision-demo-org via node --import tsx

feat(inc5): B-023/B-024 quatro olhos + preview_hash fail-closed; expire 15min

docs(inc5): runbook Automação Corte A; backlog B-023/B-024; relatórios bloco final

fix(test): harness stop timing/pools; device-metrics afterAll 60s; clock-drift warm-up
```

---

## Pendências

1. Reexecutar `coverage:gate` com VM em carga baixa (após fix provision) para fechar EXIT 0.
2. Monitorar `audit-latency` p95 — se persistir em idle, abrir ADR FR-048 (não remover fail-closed).
3. W5/W6 não executados (regra).
