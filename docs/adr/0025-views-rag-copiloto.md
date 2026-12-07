# ADR-0025 — Views SQL `copilot_v_*` como superfície RAG autorizada

**Status**: Aceita · **Data**: 2026-09-02 · **Aceite**: 2026-09-02 · **Escopo**: Incremento 4

## Contexto

Retrievers que consultam tabelas base diretamente arriscam vazar coluna esquecida no SELECT. O Copiloto
precisa de superfície SQL versionada, mascarada e coberta por RLS.

## Decisão

RAG do Copiloto consulta **exclusivamente** views `copilot_v_<domínio>` definidas na migração 0029,
com allowlist de colunas documentada em `data-model.md`.

- Proibido SQL ad-hoc ou JOIN adicional fora das views aprovadas.
- Views herdam RLS das tabelas base via políticas equivalentes.
- Nova coluna exposta exige emenda de view + revisão redaction.

## Consequências

- Migração `0029_copilot_views.sql` (views + tabelas conversa).
- Teste de contrato: retrievers referenciam só views allowlisted.

## Rastreabilidade

- ADR-0023 · plan.md · data-model.md
