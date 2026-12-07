# Quickstart — Automação Governada por IA — Corte A (Incremento 5)

**Status**: Aprovado · **Data**: 2026-09-06 · **Versão**: 1.0

**Este documento é de leitura e orientação. Nenhuma instalação ou execução é necessária ou
autorizada neste marco de artefatos de planejamento.**

---

## Pré-requisitos (quando a implementação estiver pronta)

| Pré-requisito | Status neste marco |
|---------------|--------------------|
| Incremento 4.1 integrado em `main` | Necessário; não verificado neste marco |
| Mock LLM operacional (ADR-0024) | Herdado do Inc 4 |
| Migrações `0035` e `0036` aplicadas | A criar em W1 (0034 já é seletor de escopos ativos) |
| Decisões PM D-5-01 a D-5-07 | **✓ Aprovadas — 2026-09-06** |
| VM Linux disponível e confirmada | Necessário somente para gates de integração (W4) |

---

## Papéis e permissões (D-5-01, D-5-02)

| Papel | Pode propor? | Pode aprovar/reprovar? |
|-------|:-----------:|:---------------------:|
| `admin_plataforma` | ✔ | ✔ |
| `gestor` | ✔ | ✔ |
| `engenheiro` | ✔ | — |
| `analista_noc` | — | — |
| `leitor` | — | — |

**Regra absoluta**: aprovador MUST ≠ solicitante em qualquer ambiente, incluindo `dev` e `sandbox`.
Não existe bypass de autoaprovação (D-5-04).

---

## Fluxo conceitual — proposta de automação

> Este fluxo descreve o comportamento **planejado** após implementação. Não executa hoje.

```
PASSO 1 — Engenheiro propõe
  POST /api/automacao/planos
  Body: {
    "intencao": "bloquear acesso SSH no sw-filial03",
    "dispositivo_id": "<uuid>"
  }
  → 202 Accepted: { plano_id, status: "rascunho", plano_estruturado, conflitos }

PASSO 2 — Pipeline interno (7 estágios)
  a. Parse da intenção via LLM mock → plano estruturado
  b. Resolução de contexto: dispositivo pertence ao par org+ambiente ativo? (RLS)
  c. Análise de impacto: diff calculado localmente vs estado Oxidized
  d. Detecção de conflito:
     - severity=error  → status="requer_revisao"  (bloqueia; D-5-06)
     - severity=warning → status="rascunho" + flag  (alerta; D-5-06)
     - sem conflito     → status="rascunho" (pode submeter)
  e. Persistência atômica: plan_structured + audit_log na mesma transação (D-5-07)

PASSO 3 — Preview em linguagem operacional (D-5-05)
  GET /api/automacao/planos/:id/preview
  → Diff humanizado: "Adicionar regra deny SSH (porta 22) no sw-filial03"
    Sem config bruta. Sem segredo.

PASSO 4 — Resolução de conflitos (se houver)
  Conflito warning: engenheiro confirma ciência
    POST /api/automacao/planos/:id/confirmar_ciencia
  Conflito error: engenheiro cria novo plano após resolver o problema
    (plano original permanece imutável no histórico)

PASSO 5 — Submissão para aprovação
  POST /api/automacao/planos/:id/submeter
  → status: "aguardando_aprovacao"; expires_at = now() + 48h (D-5-03)

PASSO 6 — Aprovação por gestor diferente (D-5-02)
  POST /api/automacao/planos/:id/aprovar
  Body: { "justificativa": "aprovado após revisão do impacto" }
  → status: "aprovado" + audit_log na mesma transação
  → (Corte A para aqui — nenhum comando chega ao equipamento)

PASSO 7 — Expiração (se não aprovado em 48h)
  Job automático: status="expirado"; audit_log emitido
  Aprovação posterior: 409 plano_expirado
```

---

## Verificação de saúde conceitual pós-implementação

```bash
# Health da aplicação (já existente)
curl -s https://localhost:3000/api/health | jq .

# Listar planos do par ativo (requer sessão autenticada)
curl -s -H "Cookie: session=..." \
  https://localhost:3000/api/automacao/planos | jq .

# Ver plano específico
curl -s -H "Cookie: session=..." \
  https://localhost:3000/api/automacao/planos/<id> | jq .

# Preview em linguagem operacional (D-5-05)
curl -s -H "Cookie: session=..." \
  https://localhost:3000/api/automacao/planos/<id>/preview | jq .
```

---

## Proibições absolutas (lembrete)

| Proibição | Razão |
|-----------|-------|
| Sem AWX, sem execução em equipamento | Corte A |
| Sem LLM real | Mantém mock |
| Sem autoaprovação | D-5-04 |
| Sem config bruta no preview | D-5-05 |
| Sem sobrescrita de `plan_structured` | D-5-07 |
| Worker sem acesso a `automation_plan*` | ADR-0010 |
