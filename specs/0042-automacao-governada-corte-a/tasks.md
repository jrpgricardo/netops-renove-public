# Tasks: Incremento 5 — Automação Governada por IA — Corte A

**Status**: Aprovado pelo PM · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06 — decisões D-5-01 a D-5-07 incorporadas.

Legenda: `[P]` Planejamento · `[I]` Implementação · `[E]` Execução · `[V]` Validação

---

## Fase 0 — Planejamento / aprovação PM *(CONCLUÍDA)*

- [x] T800 [P] Criar árvore `specs/0042-automacao-governada-corte-a/` (Constitution: rastreabilidade)
- [x] T801 [P] `spec.md` com user stories, FRs, SRs, critérios de sucesso (FR-080–088, SR-080–087)
- [x] T802 [P] `plan.md` com pacotes W0–W4 e decisões PM (Constitution: planejamento)
- [x] T803 [P] `data-model.md` com entidades, máquina de estados, proibições (FR-080, SR-085, SR-087)
- [x] T804 [P] `quickstart.md` (leitura; sem execução) (Constitution: documentação)
- [x] T805 [P] `tasks.md` (este arquivo) (Constitution: rastreabilidade)
- [x] T806 [P] `contracts/api-automacao-governada-v1.yaml` (contrato completo) (FR-080, FR-084, SR-082)
- [x] T807 [P] `contracts/permission-matrix.md` (matriz completa, sem `?`) (FR-081, FR-082, SR-081)
- [x] T808 [P] `checklists/requirements.md` (Constitution: qualidade)
- [x] T809 [P] `checklists/quality.md` (Constitution: qualidade)
- [x] T810 [P] ADR-0028 proposto em `docs/adr/0028-automacao-pipeline-interno.md` (FR-083, SR-080)
- [x] T811 [P] PM Ricardo aprova D-5-01 a D-5-07 — **APROVADO 2026-09-06** (FR-081, FR-082, FR-085, FR-086)
- [x] T812 [P] Atualizar contratos, data-model, spec, plan, checklists com decisões D-5-01 a D-5-07 — **CONCLUÍDO** (FR-081, FR-086, SR-081)
- [x] T813 [P] ADR-0028 atualizado para **Aprovado** (PM Ricardo, 2026-09-06) (Constitution: ADR)
- [x] T814 [P] Nota em `docs/backlog.md` referenciando Corte A planejado (Constitution: backlog)

---

## Fase 1 — W1: Modelo de dados e contratos *(liberada)*

Pré-requisito: T811–T814 ✓

- [x] T820 [I] Migração `db/migrations/0035_automacao_planos.sql` com RLS, constraints e trigger de imutabilidade de `plan_structured` (D-5-07) — **não** usar 0034 (`0034_scopes_only_active_env.sql` já existe no 4.1) (FR-080, SR-087, SC-087)
- [x] T821 [I] Migração `db/migrations/0036_automacao_audit_actions.sql` com novos `action_type` (SR-083)
- [x] T822 [I] RLS policies para `automation_plan` — isolamento por par org+ambiente (FR-088, SC-083)
- [x] T823 [I] Tipos TypeScript: `AutomationPlan`, `AutomationPlanConflict`, `PlanStatus`, `PlanConflictSeverity` (FR-080)
- [x] T824 [I] Estender `recordAudit` com novos `action_type` de automação (SR-083)
- [x] T825 [I] Permissões RBAC em contratos/`lib/rbac/`: `automation.plan.*` com papéis 1A.1 (D-5-01, D-5-02) (FR-081, FR-082)
- [x] T826 [V] Testes unitários: migração, RLS, isolamento org A vs B (SC-083), imutabilidade (SC-087)

---

## Fase 2 — W2: Endpoints de proposta, análise e preview *(liberada após W1)*

- [x] T830 [I] `POST /api/automacao/planos` — guarda RBAC (`engenheiro`, `gestor`, `admin_plataforma`) (D-5-01); erros descrevem a regra, nunca o valor (SR-086) (FR-080, FR-081)
- [x] T831 [I] Pipeline estágio 1: parse intenção via LLM mock (FR-080, SR-080)
- [x] T832 [I] Pipeline estágio 2: resolução de contexto autorizado (RLS) (FR-088, SR-084)
- [x] T833 [I] Pipeline estágio 3: análise de impacto calculada localmente (FR-083)
- [x] T834 [I] Pipeline estágio 4: detecção de conflito com classificação `error`/`warning` (D-5-06) (FR-086, SC-082)
- [x] T835 [I] Pipeline estágio 5: persistência atômica plano + auditoria fail-closed (D-5-07, SR-083) (FR-087, SC-080)
- [x] T836 [I] `GET /api/automacao/planos/:id/preview` — diff em linguagem operacional, sem config bruta (D-5-05, SR-082) (FR-084, SC-084)
- [x] T837 [I] `POST /api/automacao/planos/:id/confirmar_ciencia` — confirmação de conflitos warning (D-5-06) (FR-086, SC-082)
- [x] T838 [V] Testes unitários: proposta, análise, preview, conflito error/warning, fail-closed (SC-080, SC-082, SC-084)
- [x] T839 [V] Varredura automática: nenhum segredo nem config bruta em `preview` (SC-084)

---

## Fase 3 — W3: Aprovação, reprovação, expiração *(liberada após W2)*

- [x] T840 [I] `POST /api/automacao/planos/:id/aprovar` — guarda RBAC (`gestor`, `admin_plataforma`); aprovador ≠ solicitante (D-5-02, D-5-04) (FR-082, SR-081, SC-081)
- [x] T841 [I] Guarda de auto-aprovação: `403` + `auto_aprovacao_negada` em qualquer ambiente (D-5-04, SR-081) (SC-081)
- [x] T842 [I] `POST /api/automacao/planos/:id/reprovar` — registra justificativa (D-5-02) (FR-082)
- [x] T843 [I] `POST /api/automacao/planos/:id/submeter` — transição rascunho → aguardando_aprovacao; `expires_at = now() + 48h` (D-5-03) (FR-085, SC-086)
- [x] T844 [I] Job de expiração: varre `aguardando_aprovacao` com `expires_at <= now()`; auditado (D-5-03, FR-085) (SC-086)
- [x] T845 [I] Check constraints de estados terminais no banco (SR-085)
- [x] T846 [V] Testes unitários: aprovação, reprovação, submissão, expiração, segregação, auto-aprovação (qualquer ambiente) (SC-081, SC-086)
- [x] T847 [V] Teste de falha injetada de auditoria → rollback (SC-080)

---

## Fase 4 — W4: Gates locais e rastreabilidade *(liberada após W3)*

- [x] T850 [V] `pnpm --filter web typecheck` — zero erros (Constitution: Qualidade)
- [x] T851 [V] `pnpm --filter web lint` — zero erros (Constitution: Qualidade)
- [x] T852 [V] `pnpm --filter web test:unit` — piso 90% em `lib/automacao` e `lib/planos` em `vitest.config.ts` (SC-085)
- [x] T853 [V] `pnpm --filter web test:contract` — pass para contratos `0042` (Constitution: Qualidade)
- [x] T854 [V] `pnpm --filter web trace:check` — FRs/SRs 080–088 rastreados (Constitution: Qualidade)
- [x] T855 [V] `gitleaks dir . --no-banner` — zero segredos (Constitution: Qualidade)
- [x] T856 [P] Relatório final da Fase 0: artefatos concluídos, gates, divergências, sugestão de commit (Constitution: relatório)

---

## Notas de rastreabilidade

- Decisões D-5-01 a D-5-07: aprovadas pelo PM Ricardo em 2026-09-06.
- ADR-0028: status atualizado para **Aprovado**.
- Piso 90% em `lib/automacao` e `lib/planos` deve ser declarado em `vitest.config.ts` com
  `thresholds` específico (CLAUDE.md §Pisos). Piso sem gate não é piso.
- Fase 1–4 pode iniciar sem aguardar confirmação adicional do PM.
- Migração `0037_automacao_expire_job.sql` registra a rotina `automation_plan_expire` (FR-085).

---

## Phase 5: Convergence

- [x] T857 [V] Executar na VM Linux (`ubuntu@10.0.2.10`, `maxWorkers=1`, sem prune/`down -v`) `tests/integration/automacao-isolation.spec.ts` e `automacao-rls.spec.ts` e registrar saída (SC-083, SC-087, SR-085) — **pass 2026-09-07**: isolation 7/7, rls 12/12, scheduler-lease 15/15; `papeis-do-banco` atualizado com `expire_automation_plans_due`
- [x] T858 [V] Executar na VM `pnpm --filter web coverage:gate` com Testcontainers e confirmar pisos globais + `lib/automacao`/`lib/planos` (SC-085) — **pass 2026-09-07**: 164 files / 1575 tests; All files 82.15%; `lib/automacao` 100%; `lib/planos` 100%; `lib/scheduler` 90.39%
- [x] T859 [V] Executar E2E `tests/e2e/automacao.spec.ts` no ambiente homologado com axe; ampliar fluxos de aprovação segregada/auto-aprovação/expiração se falhar (SC-080, SC-081, SC-086) — **pass 2026-09-07**: 3/3 na VM após rebuild; login 303; SQL `RETURNING` sem alias `p`; contraste AA no disclaimer
- [x] T860 [I] Expor link de navegação para `/automacao` no shell org (descoberta UX) (FR-080) — **OrgNav** em `layout.tsx` + `components/org-nav.tsx` com RBAC e `aria-label`
- [x] T861 [V] Aplicar migrações `0035`–`0037` no Compose de homologação e validar job `automation_plan_expire` ponta a ponta (FR-085, SC-086) — **divergência explícita**: validado **somente** em Testcontainers **efêmero** (harness E2E/integração + `scheduler-crash` / `expire_automation_plans_due`); **não** aplicado nem validado em Compose persistente de homologação
- [x] T862 [P] Fechar T856: relatório consolidado Corte A + sugestão de commit (sem merge/push) (Constitution: relatório) — ver `docs/reports/2026-09-07-corte-a-t857-t862.md`

---

## Phase 6: Convergence

- [x] T863 [I] Alinhar payload da UI de aprovar/reprovar ao contrato OpenAPI (`justificativa`, não `justification`) e corrigir contraste AA do texto auxiliar em `components/automacao/planos-ui.tsx` (FR-082) — **2026-09-07**: UI+audit redact+plans params; contraste `text-neutral-400`
- [x] T864 [I] Unificar `previewFromPlan` com `buildPreview`/`hashPreview` em `lib/automacao` para o `preview_hash` corresponder ao diff de `GET …/preview` (FR-081) (SR-082) — **2026-09-07**: `previewFromPlan` → `buildPreview`; unit canônico
