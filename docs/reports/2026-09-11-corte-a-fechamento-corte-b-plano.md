# Relatório consolidado — Corte A fechado + plano Corte B (2026-09-11)

**Sem merge / push.** Após os três commits iniciais, **nenhum commit adicional** foi feito.
Correção B-025 e artefatos 0043/ADRs ficam **uncommitted** aguardando autorização.

---

## 1. Commits (somente os três pedidos)

| SHA | Mensagem |
|-----|----------|
| `ca659ba` | `fix(test): estabilizar harness, latência e provisionador` |
| `6403412` | `feat(inc5): concluir Automação Governada Corte A` |
| `5a0f79e` | `docs(inc5): adicionar runbooks e evidências do Corte A` |

Branch: `feature/inc41-hardening-producao-acesso`. Working tree suja apenas com pós-revisão (B-025 + 0043 + backlog).

---

## 2. Gates

### Locais (esta sessão, pós-commits + fix B-025 uncommitted)

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | **0** |
| `pnpm --filter web lint` | **0** |
| `pnpm --filter web test:unit` | **0** · 49 files · **458** tests |
| `pnpm --filter web test:contract` | **0** · 11 files · **242** tests |
| `pnpm --filter web trace:check` | **0** |
| `gitleaks dir . --no-banner` | **no leaks** |

### VM (evidência prévia sanitizada — carga baixa)

Fonte: `docs/reports/2026-09-11-pos-stop-orfaos-gates.md`

| Gate | Resultado |
|------|-----------|
| audit-latency ×5 | **5/5** · p95 máx 382,1 ms (≤500) |
| coverage:gate | **EXIT 0** · 165 files · 1629 passed · automacao 100% |
| test:integration | **EXIT 0** · 105 files · 931 passed |

**Nesta sessão:** VM alcançável (`load ~0,16`, `nproc=4` no momento da checagem). Coverage/integração **não** reexecutados (já verdes sob critério aprovado; serialização evitaria horas sem mudança de escopo). Integração/coverage pós-B-025 ficam para autorização futura.

---

## 3. Revisão final Corte A (subagentes)

| Frente | Veredito | Notas |
|--------|----------|-------|
| Backend ([rev](362257f8-3a0e-4e2c-b927-21632a99aedc)) | **GO** | P0 nenhum; P1 expire em `rejectPlan` → **corrigido localmente (B-025)** |
| Segurança/RLS ([rev](c807f32b-8b32-4a99-aa00-68c1d6eddc69)) | **OK com médios** | RLS/quatro olhos/sem execução OK; B-027 intent_text; D2 login (Inc 4.1) |
| Contratos/RBAC ([rev](477a4d2a-bb52-43bd-aee6-0ad86817f5fc)) | **Aprovado c/ P1** | Paridade rota↔matriz fechada; convergência `tasks.md` **SIM** |
| UX/E2E ([rev](bec0123c-b4ed-49fd-9a06-26cb7bac6521)) | Happy path OK | B-028 E2E reprovar/cancelar |
| Testes/cobertura ([rev](3e5102ee-b212-4bda-afbb-865c8497514e)) | **OK** | Coverage gate comprovado 2026-09-11 |

**Convergência 0042:** 0× `- [ ]` em `tasks.md` → **CONVERGED**.

**Evidências:** relatórios em `docs/reports/` sanitizados (sem senhas/tokens/dumps). Runbook atualizado com paridade expire em reprovar.

---

## 4. Correção inequívoca (não commitada)

- `rejectPlan` agora recusa plano vencido com `409 plano_expirado` (paridade `approvePlan` + OpenAPI).
- Teste unitário correspondente em `automacao-plans.spec.ts` (34/34 no arquivo; 458 unit total).

---

## 5. Plano Corte B (somente artefatos)

Árvore: `specs/0043-automacao-governada-corte-b/` + ADRs **Propostos** 0029–0032.

Cobre: AWX · catálogo tipado · aprovação real · segregação · janelas · pré/pós-validação · rollback · auditoria · limites por fornecedor.

Fase 0: T900–T913 e T917 **[x]**; **T914** (D-5-B-01…10) aberto — **parada obrigatória** antes de qualquer implementação.

Matriz v2 contém células `?` de propósito até o PM decidir — **nenhuma implementação de rota Corte B** enquanto houver `?`.

---

## 6. Roadmap (resumo)

| Classe | Itens |
|--------|--------|
| Bloqueador produção | B-017/W5, T639/DPA, B-013, T781 |
| MVP | B-003, B-006, 0041 T783–785, B-028, integrar commits Corte A |
| Próximo release | Corte B pós-T914, B-027, B-026 se compliance |
| Pós-MVP | W6, B-001/020–022, LLM real, tickets |

Detalhe: `docs/backlog.md` (seção 2026-09-11).

---

## 7. Decisões necessárias (PM)

1. **D-5-B-01 … D-5-B-10** — tabela em `specs/0043/.../spec.md`.
2. **ADRs 0029–0032** — aprovar / rejeitar / pedir revisão.
3. **Autorizar commits** do working tree atual (B-025 + 0043 + ADRs + backlog/runbook/report) — **não feitos** nesta sessão.
4. Cadeia W4→W5 (T781 / B-017) permanece independente do Corte A.

---

## 8. O que não foi feito (por regra)

Commit adicional · merge · push · W5/W6 · prune · reset · clean · `down -v` · firewall persistente · volume recreate · credenciais · equipamento real · LLM real · AWX · mudança de rede.
