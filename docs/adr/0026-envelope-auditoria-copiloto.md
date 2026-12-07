# ADR-0026 — Envelope de resposta e auditoria `copilot.query`

**Status**: Aceita · **Data**: 2026-09-02 · **Aceite**: 2026-09-02 · **Escopo**: Incremento 4

## Contexto

Respostas LLM livres dificultam distinguir fato de hipótese (Constitution VII). A trilha exige
allowlist de campos — o envelope estruturado alinha API, UI e auditoria.

## Decisão

Toda resposta de `POST /api/copilot/query` segue schema Zod versionado:

- `answer` (markdown pt-BR)
- `facts[]`, `inferences[]`, `unavailable[]`, `sources[]`, `recommendations[]` (`executable: false`)
- `correlation_id` (UUID v7) por turno, gerado **antes** de retrievers/LLM

Auditoria `copilot.query`: metadados allowlisted em `audit/redact.ts` — **sem** prompt/resposta
integral. Negativa RBAC sobrevive à resposta HTTP.

## Consequências

- `copilot-envelope.spec.ts` gate contratual.
- UI renderiza Fato / Inferência / Indisponível a partir do envelope.

## Rastreabilidade

- FR-002–FR-006 · SR-008, SR-011 · ADR-0023 guarda 7
