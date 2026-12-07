# Tasks: Reconciliação com Nautobot (Incremento 3A)

**Spec**: [spec.md](./spec.md) · **Plano**: [plan.md](./plan.md) · **Gerado em**: 2026-09-01

## Convenção de numeração

Incremento 3A começa em **T501**. Faixas anteriores: 1A.1 T001–T071, 1A.2 T101–T218, 1B T301–T342,
Inc 2 T401–T474.

## Marco único

Seis blocos. Testes antes da implementação. Sync read-only antes de promoção/candidatos.

---

## Bloco 1 — Decisões, contratos e modelo

- [x] T501 **ADR-0022** em `docs/adr/0022-sync-nautobot-somente-leitura.md` — (FR-005, SR-002)
- [x] T502 [P] `data-model.md` — entidades e invariantes — (FR-001–FR-014)
- [x] T503 [P] Matriz em `contracts/rbac-matrix-3.md` + cópia em `packages/contracts/rbac-matrix.md` — (SR-003)
- [x] T504 [P] Registrar ações em `packages/contracts/index.ts` — (SR-003)
- [x] T505 [P] `contracts/product-api-v1-3.yaml` — sync, promote, candidates — (FR-001, FR-009, FR-008)
- [x] T506 [P] Atualizar `connector-absences.spec.ts` — sync permitido — (SR-003)
- [x] T507 [P] Campos de auditoria sync/reconcile em `apps/web/lib/audit/redact.ts` — (FR-011–FR-013)

---

## Bloco 2 — Migrações e seed

- [x] T508 Migração `db/migrations/0028_reconciliacao_nautobot.sql` — colunas device + sync_run + sync_item + candidate — (FR-002, SR-001)
- [x] T509 RLS e políticas nas tabelas novas — (SR-001)
- [x] T510 Índices UNIQUE `nautobot_external_id` por ambiente — (FR-002)

---

## Bloco 3 — Testes primeiro (sync)

- [x] T511 [P] Contrato rotas sync/promote/candidates publicadas — (FR-001, FR-009)
- [x] T512 [P] Integração isolamento sync_run/candidate — org A não vê B — (SR-004)
- [x] T513 [P] Idempotência upsert por `nautobot_external_id` — (FR-002)
- [x] T514 [P] Worker sync: apenas GET; sem post/put/patch/delete Nautobot — (FR-005)
- [x] T515 [P] Secret-bridge `purpose=sync` — guardas ADR-0022 — (SR-002)
- [x] T516 [P] Auditoria lote start/finish + fail-closed — (FR-011, FR-013)

---

## Bloco 4 — Implementação sync

- [x] T517 Emenda `apps/web/lib/connectors/secret-bridge.ts` — `purpose=sync` — (SR-002, ADR-0022)
- [x] T518 `apps/web/lib/sync/orchestrate.ts` — orquestra claim, worker, transação — (FR-001–FR-004)
- [x] T519 Worker `apps/worker/netops_worker/connectors/nautobot_inventory.py` — paginação, sanitização — (FR-004, FR-005)
- [x] T520 Rota `POST /api/connectors/[id]/sync` — (FR-001)
- [x] T521 Rotas `GET /api/connectors/[id]/sync` e histórico — `sync.read` — (FR-014)

---

## Bloco 5 — Match, candidatos e promoção

- [x] T522 [P] Match serial automático — (FR-006)
- [x] T523 [P] Candidato IP+site sem vínculo automático — (FR-007)
- [x] T524 `apps/web/lib/sync/promote.ts` — fila e resolução de candidatos — (FR-008)
- [x] T525 `apps/web/lib/sync/promote.ts` + rota promote — Nautobot vence — (FR-009, FR-010)
- [x] T526 Rotas `GET/POST /api/reconciliation/candidates` — (FR-008, FR-014)
- [x] T527 Promoção não altera `validation_state` — teste ADR-0021 — (FR-010)

---

## Bloco 6 — UX, quickstart e convergência

- [x] T528 UI: `inventory_state`, `origin`, relatório pós-sync — (FR-004)
- [x] T529 UI: fila candidatos e diff conflito — (FR-007, FR-008)
- [x] T530 `quickstart.md` — cenários VM com Nautobot lab — (SR-004)
- [x] T531 Gates VM: integração sync + isolamento + cobertura — (SR-004)
- [x] T532 Atualizar `product-api-v1-2.yaml` comentário rotas agora em v1-3 — (FR-001)

---

## Phase 7: Convergence

- [x] T533 Criar `deploy/compose/tests/validar-reconciliacao-nautobot.sh` usando `nautobot_inventory_sim.py` e Compose real com mTLS — (SR-004)
- [x] T534 Incluir `tests/e2e/reconciliacao.spec.ts` no gate noturno VM ou documentar pré-requisito `.e2e-state.json` — (FR-008)
- [x] T535 Expor `metricasDeReconciliacao` em `lib/observability/metrics.ts` e bloco em `/api/availability` sob `sync.read` — (FR-014)
- [x] T536 Adicionar `GET /api/connectors/[id]/sync` para histórico por conector (alternativa: filtro `connector_id` em `/api/sync-runs`) — (FR-014)
- [x] T537 Marcar checkboxes T501–T532 concluídos após revisão final — (Constitution: Qualidade)
