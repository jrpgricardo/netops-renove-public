# Relatório consolidado noturno — 2026-09-10

Branch: `feature/inc41-hardening-producao-acesso` · **Sem commit / merge / push**

---

## Resumo executivo

1. **P1 device-metrics:** RCA fechada — causa = `container.stop()` variável; correção mínima aplicada; 5× pós-fix OK; **`coverage:gate` verde**.
2. **P2 Corte A:** revisões RLS/preview/RBAC OK; E2E 4/4; worker gates OK; contratos/trace locais OK; **`/speckit.converge` → CONVERGED**.
3. **P3:** runbook operador criado; 41 unit tests UI; backlog anotado (B-023/B-024 permanecem abertos).

---

## P1 — RCA `device-metrics.spec.ts`

### Causa real

`Harness.stop()` = pools postgres.js + `PostgreSqlContainer.stop()`.  
Medição (`NETOPS_HARNESS_STOP_TIMING=1`):

| Etapa | Isolado |
|-------|---------|
| pools | 40–120 ms |
| **container.stop** | **2,1–4,9 s** (variável) |
| total | 2,3–5,1 s |

Sob `coverage:gate` longo + `RYUK_DISABLED`, `container.stop` ultrapassou o **hook default 10s** (falha histórica). Sem conexão pendente / scheduler / processo de domínio.

### Correção mínima (evidência)

1. `afterAll(..., 60_000)` local — margem para Docker stop legítimo (não `hookTimeout` global).
2. `Promise.all([app.end(), owner.end(), admin.end()])` antes do docker stop.
3. Timing opcional via `process.stderr.write` + env `NETOPS_HARNESS_STOP_TIMING=1`.

### Validação

| Fase | Resultado |
|------|-----------|
| Baseline 5× | `DM_BASE_FAILS:0` |
| Pós-fix 5× | `DM_POST_FAILS:0` (stop 2,2–5,1s) |
| Dentro do coverage | ✓ `device-metrics` 73925ms |

Arquivos: `tests/support/containers.ts`, `tests/integration/device-metrics.spec.ts`  
Detalhe: `docs/reports/2026-09-10-device-metrics-afterall-rca.md`

---

## Gates

| Gate | Onde | Resultado |
|------|------|-----------|
| typecheck | Mac | OK |
| lint | Mac | OK (após stderr no timing) |
| test:unit | Mac | 444 OK; **1 flake** `provision-demo-org` (exit 1≠2) — pré-existente |
| test:contract | Mac | **241 OK** (incl. automacao-governada) |
| trace:check | Mac | **7 OK** |
| gitleaks | Mac | **no leaks** |
| coverage:gate | VM SERIAL+RYUK off | **EXIT 0** · 165 files · 1617 passed / 5 skipped · All files **82.06%** · `lib/automacao` **100%** |
| E2E automacao | VM Playwright | **4/4** (a11y + fluxo + dual-actor + rascunho) |
| worker `gates.sh` | VM docker | **EXIT 0** · 259 passed · cov **95,67%** · pisos connectors/devices OK |
| integração automacao | via coverage | isolation 7 + rls 12 OK |
| `/speckit.converge` | [converge](9bbc1088-251d-494c-88a6-307631ffee1f) | **CONVERGED** · `tasks.md` inalterado |

Evidências VM: `/tmp/vm-coverage-gate-noite.out`, `/tmp/vm-e2e-automacao-noite.out`, `/tmp/vm-worker-gates-noite.out`, `/tmp/vm-dm-{base,post}-run*.out`

---

## P2 — Revisões de segurança / produto (subagentes)

| Tema | Agente | Veredicto |
|------|--------|-----------|
| RLS / isolamento | [Revisar RLS automação](9f07c836-a728-403c-a4a4-972e42c27b3a) | OK |
| preview_hash, 48h, 4-olhos, audit | [Revisar preview e auditoria](e2eaf6c3-47ed-49aa-9093-1eadd3d8793b) | OK |
| Rotas × matriz RBAC × audit 0036 | [Revisar contratos RBAC](31f11321-31bb-4268-ae32-b600c77cd8bb) | OK |
| Runbooks / lacunas operador | [Mapear runbooks](e3d7203e-f16e-4c2c-9e9e-8d3ce5edd170) | P0 coberto pelo runbook novo |
| Convergência | [speckit converge](9bbc1088-251d-494c-88a6-307631ffee1f) | CONVERGED |

Fora de escopo respeitado: AWX, execução, escrita em equipamento, LLM real, tool-use, W5/W6.

---

## P3 — Documentação e testes leves

| Entrega | Path |
|---------|------|
| Runbook operador | `docs/runbooks/automacao-governada-corte-a.md` |
| Unit UI (41) | `tests/unit/automacao-planos-ui.spec.ts` + exports em `planos-ui.tsx` — [Melhorar testes UX](86250ed6-9124-4d27-8aee-8da4c5bed3ca) |
| Backlog (notas; sem fechar) | B-023/B-024 abertos; Inc.5 “Corte A implementado”; dívida `afterAll 600_000` — [Atualizar backlog](59dbe261-94f6-4f1f-aaf2-4701cf05f515) |
| RCA + este relatório | `docs/reports/2026-09-10-*` |

---

## Diffs relevantes desta noite (além do Corte A já no tree)

```
apps/web/tests/support/containers.ts          # timing + Promise.all ends
apps/web/tests/integration/device-metrics.spec.ts  # afterAll 60s
apps/web/components/automacao/planos-ui.tsx    # exports testáveis
apps/web/tests/unit/automacao-planos-ui.spec.ts  # novo
docs/runbooks/automacao-governada-corte-a.md  # novo
docs/backlog.md                               # notas
docs/reports/2026-09-10-*.md
(+ clock-drift warm-up já validado em sessão anterior)
```

`git diff --stat` agregado do working tree (Corte A + fixes): ver `git status` — dezenas de untracked sob `automacao/`, migrações 0035–0037, etc.

---

## Pendências

| Item | Ação |
|------|------|
| B-023 | Simetria 4-olhos em `rejectPlan` — aberto |
| B-024 | Assert runtime `preview_hash` — aberto |
| `afterAll 600_000` automacao | Alinhar a 60s em tarefa futura (nota backlog) |
| Flake `provision-demo-org` | exit 1≠2 no Mac — fora do Corte A |
| Frequência job expire (G-1) | Documentar intervalo canônico do scheduler no host |
| W5/W6 | Não executados (regra) |

---

## Commits sugeridos (não executados)

```
fix(test): margem afterAll e pools paralelos no harness — RCA device-metrics

docs(inc5): runbook Automação Corte A + notas de backlog

test(inc5): unit UI planos — vazio, erro API, status, a11y estática

feat(inc5): Automação governada Corte A — API, UI, RLS, preview, E2E
```

(agrupar conforme preferência do PM; **não** commitado nesta sessão)
