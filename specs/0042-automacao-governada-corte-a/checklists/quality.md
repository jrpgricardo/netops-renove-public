# Quality Checklist — Incremento 5 / Corte A (Automação Governada)

**Status**: Aprovado · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06.
Atualizar a cada fase implementada.

---

## Documentação (marco Fase 0 — CONCLUÍDO)

- [x] `spec.md` com user stories, FRs, SRs, critérios de sucesso (D-5 incorporadas)
- [x] `plan.md` com pacotes W0–W4 e decisões PM aprovadas
- [x] `data-model.md` com entidades, máquina de estados, proibições (D-5-06, D-5-07 incorporadas)
- [x] `quickstart.md` com papéis corretos (1A.1) e fluxo conceitual atualizado
- [x] `tasks.md` com fases e T811–T814 concluídas
- [x] `contracts/api-automacao-governada-v1.yaml` — completo, sem `[D-5-xx PENDENTE]`
- [x] `contracts/permission-matrix.md` — completo, sem `?`, papéis RBAC 1A.1
- [x] `checklists/requirements.md` — todas as decisões marcadas ✓
- [x] `checklists/quality.md` (este arquivo)
- [x] ADR-0028 atualizado para **Aprovado** (PM Ricardo, 2026-09-06)
- [x] Nota em `docs/backlog.md` referenciando Corte A planejado

---

## Gates de código (W1–W4, quando houver implementação)

| Gate | Comando | Piso | Status |
|------|---------|------|--------|
| Tipos | `pnpm --filter web typecheck` | zero erros | — (W1) |
| Lint | `pnpm --filter web lint` | zero erros | — (W1) |
| Unidade | `pnpm --filter web test:unit` | 90% em `lib/automacao`, `lib/planos` | — (W4) |
| Contrato | `pnpm --filter web test:contract` | pass `0042` | — (W4) |
| Rastreabilidade | `pnpm --filter web trace:check` | FRs/SRs 080–088 | — (W4) |
| Segredos | `gitleaks dir . --no-banner` | zero | — (W4) |

> Piso 90% DEVE ser declarado em `vitest.config.ts` com `thresholds` específico para os módulos
> `lib/automacao` e `lib/planos` antes de W4. Piso sem gate não é piso (CLAUDE.md).

---

## Invariantes de segurança (verificar em todo PR de W1–W4)

- [ ] Nenhum valor de segredo nem config bruta em `preview` (SC-084) — varredura automática
- [ ] Auto-aprovação resulta em `403` + evento auditado em qualquer ambiente (SC-081, D-5-04)
- [ ] Falha de auditoria injetada → rollback verificado (SC-080)
- [ ] Isolamento org A vs org B verificado em teste unitário (SC-083)
- [ ] Plano terminal (`expirado`, `reprovado`, `aprovado`, `cancelado`) rejeita nova transição (SR-085)
- [ ] `plan_structured` não sobrescrito após criação (SC-087, D-5-07)
- [ ] Worker sem acesso a `automation_plan*` (ADR-0010)
- [ ] Conflito `error` bloqueia aprovação (D-5-06); só reanálise explícita desbloqueia
- [ ] Expiração de 48h auditada; aprovação posterior bloqueada com `409 plano_expirado` (D-5-03)

---

## Sequência operacional W1 → W2 → W3 → W4

### W1 — Modelo de dados e contratos
- [ ] Migrações `0035` e `0036` com reversão documentada (0034 = scopes ativos do Inc 4.1)
- [ ] RLS habilitado e testado para `automation_plan` (par org+ambiente)
- [ ] Trigger/constraint imutabilidade de `plan_structured` (D-5-07)
- [ ] `expires_at` definido na submissão (D-5-03); NULL no rascunho
- [ ] Constraint `ck_auto_aprovacao` (D-5-04)
- [ ] Tipos TypeScript alinhados ao contrato YAML v1.0
- [ ] `audit_log` estendido com novos `action_type`
- [ ] Permissões `automation.plan.*` declaradas em `lib/rbac/` com papéis 1A.1 (D-5-01, D-5-02)

### W2 — Proposta, análise, preview
- [ ] Pipeline de 7 estágios implementados e testados individualmente
- [ ] Preview em linguagem operacional sem config bruta (D-5-05)
- [ ] Conflito `error` → `requer_revisao` (D-5-06)
- [ ] Conflito `warning` → flag + confirmação de ciência obrigatória (D-5-06)
- [ ] Persistência atômica com auditoria fail-closed (D-5-07)
- [ ] Varredura automática: nenhum segredo nem config bruta em `preview`

### W3 — Aprovação, reprovação, expiração
- [ ] Segregação solicitante ≠ aprovador (banco + aplicação, D-5-02, D-5-04)
- [ ] Sem bypass em sandbox ou dev (D-5-04)
- [ ] Job de expiração com TTL 48h (D-5-03)
- [ ] Todas as transições terminais bloqueadas por constraint
- [ ] `automation.plan.auto_approve_denied` auditado independentemente do rollback

### W4 — Gates
- [ ] `pnpm --filter web typecheck` — zero erros
- [ ] `pnpm --filter web lint` — zero erros
- [ ] `pnpm --filter web test:unit` — piso 90% declarado e verificado
- [ ] `pnpm --filter web test:contract` — pass `0042`
- [ ] `pnpm --filter web trace:check` — FR/SR 080–088
- [ ] `gitleaks dir . --no-banner` — zero

---

## Proibições explícitas (Constitution / spec)

- [ ] Ausência de chamada real a AWX em qualquer módulo `lib/automacao`
- [ ] Ausência de escrita em equipamento em qualquer caminho de código
- [ ] Ausência de LLM real (somente mock/stub)
- [ ] Ausência de tool-use livre delegado ao modelo
- [ ] Worker sem import de driver PostgreSQL, sem token OpenBao, sem rota para planos
- [ ] Nenhuma rota `/planos/:id/executar` ou equivalente neste corte
- [ ] Não há UI frontend implementada (API apenas)
