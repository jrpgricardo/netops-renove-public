# Tasks: Copiloto IA de Consulta e Diagnóstico (Incremento 4)

**Spec**: [spec.md](./spec.md) · **Plano**: [plan.md](./plan.md) · **Gerado em**: 2026-09-02

## Convenção de numeração

Incremento 4 começa em **T601**. Faixa anterior: 3A T501–T537.

## Marco único

Sete blocos. ADRs e contratos antes de código. Testes de isolamento/redação antes dos retrievers.
Gateway LLM mockado em CI — **sem** provedor real.

---

## Bloco 1 — Decisões, contratos e modelo

- [x] T601 **ADR-0023** em `docs/adr/0023-copiloto-somente-consulta.md` — (SR-001, SR-011)
- [x] T602 **ADR-0024** em `docs/adr/0024-gateway-llm-desacoplado.md` — (SR-003, SR-009)
- [x] T602b **ADR-0025** views `copilot_v_*` — (SR-002, SR-010)
- [x] T602c **ADR-0026** envelope + auditoria — (FR-002, SR-011)
- [x] T603 [P] `data-model.md` — entidades copilot + catálogo fontes — (FR-007, FR-009, SR-001)
- [x] T604 [P] Matriz em `contracts/rbac-matrix-4.md` + cópia em `packages/contracts/rbac-matrix.md` — (SR-002)
- [x] T605 [P] Registrar ações em `packages/contracts/index.ts` — (SR-002)
- [x] T606 [P] `contracts/product-api-v1-4.yaml` + `contracts/security-requirements.md` — (FR-001, SR-015)
- [x] T607 [P] Campos auditoria `copilot.query` em `apps/web/lib/audit/redact.ts` — (SR-005, FR-005)

---

## Bloco 2 — Migração

- [x] T608 Migração `db/migrations/0029_copilot_views.sql` — views `copilot_v_*` + tabelas conversa — (SR-001, SR-002)
- [x] T608b Seed `copilot_source_catalog` — domínio ↔ RBAC ↔ view — (FR-009)
- [x] T609 RLS e políticas nas tabelas copilot — (SR-001, SR-004)

---

## Bloco 3 — Testes primeiro

- [x] T610 [P] Contrato envelope + paridade rota/matriz 4 — `copilot-envelope.spec.ts`, `route-permission-parity-4.spec.ts` — (FR-002, ADR-0026)
- [x] T611 [P] Isolamento — `copilot-isolation.spec.ts` — (SR-004, SR-013)
- [x] T612 [P] RBAC — `copilot-rbac-denial.spec.ts` — (SR-002, SR-012)
- [x] T613 [P] Redação — `copilot-redaction.spec.ts`, `copilot-no-secret-context.spec.ts` — (SR-010, SR-014)
- [x] T614 [P] Fail-closed — `copilot-audit-fail-closed.spec.ts` (LLM mock não invocado) — (SR-011)
- [x] T615 [P] Injection + varredura — `copilot-no-secret-path.spec.ts` — (SR-004, SR-006)
- [x] T637 [P] Retenção purge 90d — `copilot-retention-purge.spec.ts` + `db/maintenance/purge_copilot_conversations.sql`; evento auditado `copilot.retention.purge`; org vizinha intocada — (FR-013, decisão PM retenção)
- [x] T640 [P] Leitor RBAC — `copilot-leitor-rbac.spec.ts` — leitor com `copilot.query` + `device.read` consulta; sem `connector.read` → domínio em `unavailable[]` — (SR-003, FR-008)

---

## Bloco 4 — Núcleo Copiloto

- [x] T616 `apps/web/lib/copilot/redact-context.ts` — allowlists + strip global — (SR-010)
- [x] T617 `apps/web/lib/copilot/retrievers/*` — SQL scoped + RBAC — (FR-007, FR-008)
- [x] T618 `apps/web/lib/copilot/context-pack.ts` — montagem pacote mascarado — (FR-003, FR-010)
- [x] T619 `apps/web/lib/copilot/intent.ts` — classificação domínios (sem tool-use livre) — (FR-007)
- [x] T620 `apps/web/lib/copilot/llm-gateway.ts` — cliente HTTP + mock — (SR-009)
- [x] T639 `apps/web/lib/copilot/openai-compatible-gateway.ts` — gateway OpenAI-compatible real com chave de ambiente; sem chave → `MockLlmGateway`; CI nunca envia chave — (SR-003, ADR-0024; 2026-11-29 interno Renove)
- [x] T638 `apps/web/lib/copilot/data-freshness.ts` — limiares **> 24 h** (`staleWarning`) e **> 7 dias** (`unavailable[]` / `stale_data`); propagar em `data_freshness` — (FR-014, FR-016)
- [x] T638b [P] Frescor stale — `copilot-stale-thresholds.spec.ts` — cenários 24h/7d e inferência cautelosa — (FR-015, FR-016)
- [x] T621 `apps/web/lib/copilot/orchestrate.ts` — fluxo query → audit → envelope — (FR-001, FR-006, SR-005)

---

## Bloco 5 — API

- [x] T622 Rota `POST /api/copilot/query` — (FR-001)
- [x] T623 Rotas `GET /api/copilot/conversations` e `[id]` — (FR-011, FR-012)

---

## Bloco 6 — UX pt-BR

Ver [ux-spec.md](./ux-spec.md) (drawer + `/copiloto`, Fato/Inferência/Indisponível, axe).

- [x] T624 UI chat `apps/web/app/(org)/copiloto/` — drawer + rota dedicada (ux-spec §1) — (FR-017, FR-018)
- [x] T625 Componentes evidência — cartões + correlation_id + badges frescor 24 h/7 d (ux-spec §3–4) — (FR-003, FR-005, FR-014, FR-018)
- [x] T626 Recomendações checklist desabilitado — sem botões mutáveis (ux-spec §5) — (FR-006, FR-015)
- [x] T627 E2E `tests/e2e/copiloto.spec.ts` — smoke pt-BR + axe — (FR-017, SC-001)
- [x] T628 `quickstart.md` — cenários pergunta/resposta com mock LLM — (SC-005)

---

## Bloco 7 — Convergência e gates

- [x] T629 Estender `traceability.spec.ts` incremento 4A — (Constitution: Qualidade)
- [x] T630 Piso 90% `lib/copilot/**` em `vitest.config.ts` — (Constitution: Qualidade)
- [x] T631 Gate VM — integração copilot com gateway mock; **sem** equipamento real — (SR-004)
- [x] T632 Atualizar comentário v1-3 → rotas copilot em v1-4 — (Constitution: Qualidade)
- [x] T633 Marcar T601–T640 após revisão PM — (Constitution: Qualidade)

---

## Phase 8: Pós-marco (backlog — não bloqueia Inc 4)

- [x] T634 `copilot.feedback` — thumbs + correção — (migração 0075 + API + UI) — (FR-011, FR-012)
- [x] T635 Ação assistida — preparar deep-link sem executar — (`acao-assistida.ts`) — (FR-019, FR-006)
- [x] T636 Indexação docs externas — tabela `copilot_doc` + view `copilot_v_docs` (0077) + `db/maintenance/index-copilot-docs.sh` (60 runbooks) — (Constitution: Qualidade)

---

## Phase 9: Convergence

- [x] T641 View `copilot_v_validation_raw` + domínio/retriever gated por `device.raw_output.read` (excerpt ≤2 KB de `discovery_raw.content_redacted`); intent pt-BR para "saída SSH/bruta"; sem permissão → `unavailable[permission_denied]`; com permissão → fatos redigidos — (FR-010) data-model `validation_attempt.raw`, US1/AC saída bruta

---

## Phase 10: Convergence

- [x] T642 Aplicar `WITH (security_invoker = true)` e filtro explícito de escopo (`current_org()`/`current_env()`) em todas as views `copilot_v_*` da 0029 + `validation_raw`; endurecer funções de escopo e políticas Inc3/4 com cast inseguro — (SR-001, SR-004)

---

## Phase 11: Convergence

- [x] T643 Gate de latência SC-004: suíte de integração com `MockLlmGateway` medindo p95 ≤ 15 s de `orchestrateCopilotQuery` / `POST /api/copilot/query` (amostra ≥ 20), registrando baseline em artefato versionado — (SC-004)
