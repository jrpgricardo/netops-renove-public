# Modelo de Dados — Incremento 5 / Corte A (Automação Governada)

**Status**: Aprovado · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06 — D-5-03, D-5-04, D-5-06, D-5-07 incorporados.

---

## Escopo

| Inclui | Não inclui |
|--------|-----------|
| Entidades `automation_plan` e `automation_plan_conflict` | Entidades de execução real (AWX jobs, device writes) |
| Estados da máquina de estados de planos | Logs de execução em equipamento |
| Extensão da tabela `audit_log` com novos `action_type` | Novas colunas em `users`, `organizations`, `devices` |
| Migração `0035_automacao_planos.sql` | Segredos, tokens ou credenciais persistidos |
| Migração `0036_automacao_audit_actions.sql` | Payload bruto de LLM |

Regras transversais da constituição (par org+ambiente, RLS, trilha somente-adição, sem valor de
segredo) **permanecem e se aplicam** — este incremento não as relaxa.

---

## Entidade principal: `automation_plan`

```sql
-- migration: 0035_automacao_planos.sql (a criar em W1; 0034 = scopes ativos Inc 4.1)
CREATE TABLE automation_plan (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id          UUID NOT NULL REFERENCES organizations(id),
    environment_id  UUID NOT NULL REFERENCES environments(id),
    created_by      UUID NOT NULL REFERENCES users(id),
    approved_by     UUID REFERENCES users(id),           -- NULL até aprovação (D-5-02)
    status          TEXT NOT NULL DEFAULT 'rascunho',
    intent_text     TEXT NOT NULL,                       -- intenção em linguagem natural
    plan_structured JSONB NOT NULL,                      -- plano gerado; IMUTÁVEL após criação (D-5-07)
    impact_summary  JSONB,                               -- análise de impacto
    conflict_count  INTEGER NOT NULL DEFAULT 0,
    has_blocking_conflicts BOOLEAN NOT NULL DEFAULT FALSE, -- true se há severity = 'error' (D-5-06)
    preview_hash    TEXT,                                -- SHA-256 do diff; sem conteúdo bruto
    -- TTL 48h calculado na transição para aguardando_aprovacao (D-5-03)
    -- NULL enquanto em rascunho/requer_revisao
    expires_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_status CHECK (status IN (
        'rascunho', 'aguardando_aprovacao', 'requer_revisao',
        'aprovado', 'reprovado', 'expirado', 'cancelado'
    )),
    -- Auto-aprovação negada em qualquer ambiente (D-5-04)
    CONSTRAINT ck_auto_aprovacao CHECK (approved_by IS NULL OR approved_by <> created_by)
);

-- RLS: isolamento por par org+ambiente (Constitution II)
ALTER TABLE automation_plan ENABLE ROW LEVEL SECURITY;

CREATE POLICY automation_plan_tenant_isolation ON automation_plan
    USING (
        org_id = current_setting('app.current_org_id')::uuid
        AND environment_id = current_setting('app.current_environment_id')::uuid
    );
```

### Imutabilidade de `plan_structured` (D-5-07)

- `plan_structured` é gravado na **criação** do plano, na mesma transação da auditoria (`automation.plan.created`).
- Nenhum caminho de aplicação pode sobrescrever este campo após a gravação inicial.
- **Regenerar o plano** equivale a criar um novo registro via `POST /api/automacao/planos` (novo `id`). O plano original permanece inalterado no histórico de auditoria.
- Trigger ou check constraint em W1 deve rejeitar `UPDATE` de `plan_structured`.

### TTL de 48 horas (D-5-03)

- `expires_at` é definido como `now() + INTERVAL '48 hours'` **no momento da transição** `rascunho → aguardando_aprovacao`.
- Enquanto o plano está em `rascunho` ou `requer_revisao`, `expires_at = NULL`.
- O job de expiração (W3) varre `status = 'aguardando_aprovacao' AND expires_at <= now()` e emite `automation.plan.expired` na mesma transação.

---

## Entidade: `automation_plan_conflict`

```sql
CREATE TABLE automation_plan_conflict (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id     UUID NOT NULL REFERENCES automation_plan(id),
    device_id   UUID REFERENCES devices(id),
    description TEXT NOT NULL,    -- descrição operacional do conflito (sem segredo)
    -- error = impeditivo (bloqueia aprovação) | warning = alerta (exige reanálise) (D-5-06)
    severity    TEXT NOT NULL CHECK (severity IN ('warning', 'error')),
    detected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- somente-adição; papel netops_app sem UPDATE nem DELETE
```

### Regra de conflito (D-5-06)

| Severidade | Efeito no estado | Ação exigida do solicitante |
|------------|-----------------|----------------------------|
| `error` (impeditivo) | Plano → `requer_revisao`; `has_blocking_conflicts = true` | Submeter reanálise explícita (novo plano ou resolver conflito) |
| `warning` (alerta) | Plano permanece em `rascunho`; `has_blocking_conflicts = false` | Chamar `POST /planos/:id/confirmar_ciencia` antes de enviar para aprovação |
| Nenhum conflito | Plano pode seguir para `aguardando_aprovacao` diretamente | — |

---

## Máquina de estados de `automation_plan.status`

```
                                  ┌─────────────────────────────────────┐
                                  ↓                                     │
rascunho ──[sem conflito error]──→ aguardando_aprovacao ──→ aprovado    │
    │     ──[warning + ciência]──→         │            (terminal)      │
    │                                      ├──→ reprovado               │
    │                                      │    (terminal)              │
    │                                      └──→ expirado (48h, D-5-03)  │
    │                                           (terminal)              │
    ├──[conflito error]──→ requer_revisao ──────────────────────────────┘
    │                    (→ aguardando_aprovacao após resolução)
    │                    └──→ cancelado (terminal)
    └──→ cancelado
         (terminal)
```

**Transições impedidas por check constraint + lógica de aplicação**:
- Qualquer estado terminal (`aprovado`, `reprovado`, `expirado`, `cancelado`) → qualquer outro estado.
- `aguardando_aprovacao` com `has_blocking_conflicts = true` → `aprovado` (conflito impeditivo).
- `approved_by = created_by` → bloqueado por `ck_auto_aprovacao` (D-5-04).

---

## Extensão de `audit_log` — novos `action_type`

```sql
-- migration: 0036_automacao_audit_actions.sql (a criar em W1)
-- Novos valores aceitos em audit_log.action_type:
--   'automation.plan.created'              -- gravação inicial do plano + plan_structured
--   'automation.plan.submitted'            -- rascunho → aguardando_aprovacao; expires_at definido
--   'automation.plan.awareness_confirmed'  -- solicitante confirmou ciência de conflitos warning
--   'automation.plan.conflict_detected'    -- conflito detectado no pipeline
--   'automation.plan.requires_review'      -- conflito error → requer_revisao
--   'automation.plan.approved'             -- aprovador ≠ solicitante
--   'automation.plan.rejected'             -- reprovado; justificativa registrada
--   'automation.plan.expired'              -- job 48h (D-5-03)
--   'automation.plan.cancelled'            -- cancelado pelo solicitante ou gestor/admin
--   'automation.plan.auto_approve_denied'  -- tentativa de auto-aprovação; evento de segurança
```

Todos persistidos na **mesma transação** da operação (fail-closed, Constitution III).

---

## Proibições no modelo

- `plan_structured`, `intent_text` e `impact_summary`: MUST NOT conter valor de segredo, credencial, senha, token ou certificado.
- `approved_by = created_by`: bloqueado por `ck_auto_aprovacao` (banco) **e** guarda na camada de aplicação. Válido em qualquer ambiente (D-5-04).
- Papel `netops_app`: sem `BYPASSRLS`, sem `UPDATE`/`DELETE` na tabela `audit_log`.
- Worker Python: sem acesso às tabelas `automation_plan*` — sem driver, sem token, sem rota (ADR-0010).
- `expires_at` definido apenas na transição para `aguardando_aprovacao` — nunca na criação do rascunho.

---

## Relação com domínio existente

| Entidade existente | Relação |
|--------------------|---------|
| `organizations` | FK obrigatória em `automation_plan` |
| `environments` | FK obrigatória — par com `org_id` |
| `users` | FK em `created_by` e `approved_by` |
| `devices` | FK opcional em `automation_plan_conflict` |
| `audit_log` | Estendida com novos `action_type`; sem nova coluna |
| `connectors` | Nenhuma relação neste corte |
