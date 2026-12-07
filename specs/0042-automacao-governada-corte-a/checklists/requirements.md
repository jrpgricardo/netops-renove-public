# Specification Quality Checklist: Automação Governada por IA — Corte A (Incremento 5)

**Status**: Aprovado · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06 — todas as decisões D-5 incorporadas.

---

## Content Quality

- [x] Visão do incremento clara e sem ambiguidade
- [x] Dependências de outros incrementos declaradas
- [x] Restrições absolutas (sem AWX, sem execução, sem LLM real) declaradas explicitamente
- [x] Fora de escopo declarado
- [x] Rastreabilidade ao PRD e Constitution presentes
- [x] Decisões PM D-5-01 a D-5-07 respondidas e incorporadas — **APROVADO 2026-09-06**

---

## Requirement Completeness

| Requisito | Spec | Contrato | Matriz | Nota |
|-----------|:----:|:--------:|:------:|------|
| FR-080 Proposta | ✓ | ✓ | ✓ | Papéis: engenheiro, gestor, admin_plataforma (D-5-01) |
| FR-081 Preview linguagem operacional | ✓ | ✓ | ✓ | Sem config bruta (D-5-05) |
| FR-082 Aprovação | ✓ | ✓ | ✓ | Papéis: gestor, admin_plataforma (D-5-02) |
| FR-083 Reprovação | ✓ | ✓ | ✓ | Mesmos papéis de aprovação (D-5-02) |
| FR-084 Conflito error/warning | ✓ | ✓ | ✓ | error bloqueia; warning exige ciência (D-5-06) |
| FR-085 Expiração 48h | ✓ | ✓ | ✓ | TTL definido na submissão (D-5-03) |
| FR-086 Contexto RLS | ✓ | ✓ | ✓ | Par org+ambiente imposto no banco |
| FR-087 Plano estruturado | ✓ | ✓ | ✓ | Imutável após criação (D-5-07) |
| FR-088 Confirmar ciência warning | ✓ | ✓ | ✓ | Substituído por rota explícita (D-5-06) |
| SR-080 Worker sem acesso | ✓ | — | ✓ | ADR-0010 preservado |
| SR-081 Auto-aprovação | ✓ | ✓ | ✓ | Negada em qualquer ambiente (D-5-04) |
| SR-082 Preview sem segredo/bruto | ✓ | ✓ | ✓ | Sem config bruta e sem segredo (D-5-05) |
| SR-083 Fail-closed | ✓ | ✓ | ✓ | Constitution III |
| SR-084 Conflito não-silenciável | ✓ | ✓ | ✓ | error → requer_revisao (D-5-06) |
| SR-085 Terminal imutável | ✓ | ✓ | ✓ | Check constraint no banco |
| SR-086 Erro sem detalhe | ✓ | ✓ | ✓ | ErrorResponse.error descreve regra |
| SR-087 plan_structured imutável | ✓ | ✓ | ✓ | Trigger/constraint em W1 (D-5-07) |

---

## Feature Readiness

- [x] User stories com cenários de teste definidos (US1–US7)
- [x] Critérios de sucesso SC-080–SC-087 declarados
- [x] Máquina de estados documentada em `data-model.md` (D-5-06, D-5-07)
- [x] Proibições explicitadas no modelo de dados
- [x] Contrato de API completo (sem `[D-5-xx PENDENTE]`)
- [x] Matriz de permissão completa (sem `?`) — papéis 1A.1 declarados
- [x] Papéis autorizados a propor: `engenheiro`, `gestor`, `admin_plataforma` (D-5-01) ✓
- [x] Papéis autorizados a aprovar: `gestor`, `admin_plataforma` (D-5-02) ✓
- [x] TTL de expiração: 48h em `aguardando_aprovacao` (D-5-03) ✓
- [x] Sem autoaprovação em nenhum ambiente (D-5-04) ✓
- [x] Preview em linguagem operacional sem config bruta (D-5-05) ✓
- [x] Conflito `error` bloqueia; `warning` exige reanálise (D-5-06) ✓
- [x] Imutabilidade de `plan_structured`; regenerar = novo plano (D-5-07) ✓
- [x] ADR-0028 aprovado (PM Ricardo, 2026-09-06) ✓

---

## Implementação (W1–W4)

| Fase | Pré-requisito | Status |
|------|--------------|--------|
| W1 — Modelo de dados e contratos | Decisões PM ✓ | **Liberado** |
| W2 — Proposta, análise, preview | W1 concluído | Aguarda W1 |
| W3 — Aprovação, reprovação, expiração | W2 concluído | Aguarda W2 |
| W4 — Gates locais e rastreabilidade | W1–W3 concluídos | Aguarda W3 |

---

## Notas

- Piso de cobertura 90% em `lib/automacao` e `lib/planos` DEVE ser declarado em `vitest.config.ts`
  com `thresholds` específico antes de W4 (CLAUDE.md §Pisos). Piso sem gate não é piso.
- Qualquer item marcado sem ✓ em produção bloqueia a fase correspondente.
