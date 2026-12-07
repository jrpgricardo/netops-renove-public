# Implementation Plan: Automação Governada por IA — Corte A (Incremento 5)

**Status**: Aprovado pelo PM · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06 — decisões D-5-01 a D-5-07 incorporadas.

---

## Decisões PM incorporadas

Todas as decisões D-5-01 a D-5-07 foram aprovadas em 2026-09-06. Não há bloqueio pendente.
Os pacotes W1–W4 estão liberados na sequência descrita abaixo.

| ID | Decisão | Impacto nos pacotes |
|----|---------|---------------------|
| D-5-01 | Propor: `engenheiro`, `gestor`, `admin_plataforma` | W1: contratos + guardas RBAC |
| D-5-02 | Aprovar: apenas `gestor` ou `admin_plataforma`; solicitante ≠ aprovador | W1: contratos; W3: FR-082 |
| D-5-03 | TTL 48h em `aguardando_aprovacao` + auditoria de expiração | W3: job de expiração |
| D-5-04 | Sem autoaprovação em nenhum ambiente (nem sandbox) | W3: lógica de aprovação |
| D-5-05 | Preview em linguagem operacional, sem config bruta | W2: FR-081 + contrato |
| D-5-06 | Conflito `error` → bloqueia (`requer_revisao`); `warning` → alerta + reanálise explícita | W2: FR-084 + máquina de estados |
| D-5-07 | Plano imutável na mesma transação da auditoria; regenerar = novo plano | W1: data-model + ADR-0028 |

---

## Summary

O Corte A entrega o **pipeline de governança** em quatro semanas de implementação (W1–W4), sem
execução real, AWX, LLM real nem escrita em equipamento. A arquitetura reusa o gateway LLM mock
(ADR-0024), o envelope de auditoria (ADR-0026) e a máquina de estados fail-closed (Constitution
Princípio III + V).

**Este commit de artefatos**: somente planejamento e contratos. Nenhum código de produto nesta entrega.

---

## Pacotes W0–W4

| Pacote | Foco | Pré-requisito | Status |
|--------|------|--------------|--------|
| W0 | Aprovação PM das decisões D-5-01 a D-5-07; ADR-0028 proposto | — | **CONCLUÍDO** |
| W1 | Modelo de dados, migrações, contratos de API, matriz de permissão | D-5-01, D-5-02, D-5-07 ✓ | Liberado |
| W2 | Endpoints de proposta, análise de impacto, detecção de conflito, preview | D-5-05, D-5-06 ✓ | Liberado após W1 |
| W3 | Endpoints de aprovação/reprovação, auditoria fail-closed, expiração 48h | D-5-03, D-5-04 ✓ | Liberado após W2 |
| W4 | Testes unitários (piso 90%), contrato, rastreabilidade, gates locais | W1–W3 concluídos | Liberado após W3 |

---

## Technical Context

- **Stack**: Next.js (App Router), TypeScript, PostgreSQL (RLS), OpenBao (somente referência de segredo — nunca valor).
- **LLM**: mock (igual ao Inc 4 — sem LLM real neste corte).
- **Worker**: não acessa banco nem cofre — sem alteração.
- **Papéis RBAC (1A.1)**: `admin_plataforma`, `gestor`, `engenheiro`, `analista_noc`, `leitor`.
- **Auditoria**: `recordAudit` recebe a transação ativa; modelo fail-closed existente estendido para novos `action_type` de automação.
- **RLS**: par org+ambiente imposto no banco; papel `netops_app` sem `BYPASSRLS`.
- **Docs / contratos**: esta pasta + ADR-0028 (aprovado).
- **Código futuro** (fora deste commit): `apps/web/app/api/automacao/`, `lib/automacao/`,
  `db/migrations/0035_automacao_planos.sql`, `db/migrations/0036_automacao_audit_actions.sql`
  (não usar 0034 — reservada a `0034_scopes_only_active_env.sql` do Inc 4.1).

---

## Detalhamento por pacote

### W1 — Modelo de dados e contratos (≈5 dias)

1. Migração `0035_automacao_planos.sql`:
   - Tabela `automation_plan` com `plan_structured JSONB NOT NULL` (imutável — D-5-07).
   - `expires_at = created_at + INTERVAL '48 hours'` calculado na transição para `aguardando_aprovacao` (D-5-03).
   - `CONSTRAINT ck_auto_aprovacao CHECK (approved_by IS NULL OR approved_by <> created_by)` (D-5-04).
   - Tabela `automation_plan_conflict` com `severity IN ('warning', 'error')` (D-5-06).
   - RLS por par `(org_id, environment_id)`.
2. Migração `0036_automacao_audit_actions.sql`: novos `action_type` para automação.
3. Contratos de API e matriz de permissão atualizados (papéis 1A.1, sem `?`).
4. Tipos TypeScript derivados do contrato YAML.
5. Testes unitários de migração e RLS.

### W2 — Proposta, análise e preview (≈7 dias)

1. `POST /api/automacao/planos`: guarda RBAC (`engenheiro`, `gestor`, `admin_plataforma`).
2. Pipeline 7 estágios (ver spec): parse NL → contexto → impacto → conflitos → plano → gravação atômica.
3. Detecção de conflito:
   - `error` → estado `requer_revisao`.
   - `warning` → estado `rascunho` com flag `conflitos_alertas`; confirmação de ciência obrigatória.
4. `GET /api/automacao/planos/:id/preview`: diff em linguagem operacional sem config bruta (D-5-05).
5. `POST /api/automacao/planos/:id/confirmar_ciencia`: confirma ciência de conflitos `warning`.
6. Testes unitários: proposta, análise, preview, conflito, fail-closed.
7. Varredura automática: nenhum segredo em `preview`.

### W3 — Aprovação, reprovação, expiração (≈5 dias)

1. `POST /api/automacao/planos/:id/aprovar`:
   - Guarda RBAC: `gestor` ou `admin_plataforma`.
   - Guarda segregação: `approved_by ≠ created_by` (aplicação + banco, D-5-02, D-5-04).
   - Sem bypass em qualquer ambiente.
2. `POST /api/automacao/planos/:id/reprovar`: registra justificativa.
3. Job de expiração: varre `status = 'aguardando_aprovacao' AND expires_at <= now()`; transição auditada (D-5-03).
4. Check constraints: estados terminais não aceitam nova transição.
5. Testes unitários: aprovação, reprovação, expiração, segregação, auto-aprovação.
6. Teste de falha injetada de auditoria → rollback.

### W4 — Gates locais e rastreabilidade (≈3 dias)

1. `pnpm --filter web typecheck` — zero erros.
2. `pnpm --filter web lint` — zero erros.
3. `pnpm --filter web test:unit` — piso 90% em `lib/automacao` e `lib/planos` declarado em `vitest.config.ts`.
4. `pnpm --filter web test:contract` — pass para contratos `0042`.
5. `pnpm --filter web trace:check` — FRs/SRs 080–088 rastreados.
6. `gitleaks dir . --no-banner` — zero segredos.

---

## Proibições técnicas

| Proibição | Razão |
|-----------|-------|
| Sem AWX nem engine de execução | Corte A não executa |
| Sem escrita em equipamento | Corte A não executa |
| Sem LLM real | Mantém mock (ADR-0024) |
| Sem tool-use livre | Constitution Princípio V |
| Worker sem acesso a `automation_plan*` | ADR-0010 |
| Sem `BYPASSRLS` no papel `netops_app` | Constitution II |
| Sem `plan_structured` sobrescrito | D-5-07 / SR-087 |
| Sem autoaprovação em qualquer ambiente | D-5-04 / SR-081 |

---

## Rastreabilidade

- Spec: `0042-automacao-governada-corte-a/spec.md`
- ADR-0028 (aprovado)
- Constitution Princípios III e V
- PRD §5, §8.4, §9
