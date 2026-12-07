# Requisitos de segurança — Incremento 4 Copiloto

Fonte normativa para `spec.md` (SR). ADR: [0023](../../../docs/adr/0023-copiloto-somente-consulta.md).

## SR (spec)

| ID | Requisito |
|---|---|
| SR-001 | `copilot.query` validado antes de retrieval ou LLM |
| SR-002 | Retrievers deny-by-default; só allowlist versionada |
| SR-003 | Chunk exige RBAC da fonte; negado → `unavailable[]` sem vazamento cross-tenant |
| SR-004 | Sem import/call de `secret-bridge.ts` / `devices/secret-bridge.ts` |
| SR-005 | Sem disparo de escrita, rotas mutáveis ou worker |
| SR-006 | RLS; pool sem BYPASSRLS |
| SR-007 | Histórico: threads próprias (`copilot.conversation.read`) |
| SR-008 | Respostas citam origem, frescor, incerteza rotulada |
| SR-009 | LLM recebe só payload redigido; sem credencial de sessão/cofre |
| SR-010 | Redação obrigatória pré-LLM; falha aborta consulta |
| SR-011 | `copilot.query` gravado **antes** do LLM; falha → 503, LLM não invocado |
| SR-012 | Negativa RBAC → `authz.denied` sobrevive à resposta |
| SR-013 | Teste isolamento org A/B |
| SR-014 | Nenhum campo proibido em fixture de contexto LLM |
| SR-015 | Retenção MVP **90 dias**; purge automatizado auditado (`copilot.retention.purge`); configurável por org — backlog B-022 |

**Leitor:** perfil com `copilot.query` e `copilot.conversation.read` habilitados; escopo efetivo
de resposta continua limitado pelas ações de domínio do perfil (`device.read`, `alert.read`,
`sync.read`, etc.) — negado no retriever → `unavailable[]`, sem exceção cross-tenant.

## Campos que NUNCA entram no contexto LLM

| Categoria | Exemplos |
|---|---|
| Segredos | senha, token, community, chave, valor cofre |
| Identidade | cookie, JWT, session id, API key |
| Bruto | validation raw output sem permissão + redação |
| Infra | stack trace, DSN, caminho filesystem |
| Cross-tenant | org/env de outro par |
| Trilha integral | params audit completos |

Regra: **se não pode ir à trilha, não entra no LLM.**

## Fail-closed

| Cenário | Comportamento |
|---|---|
| Falha INSERT trilha pré-LLM | Abort; 503; LLM não chamado |
| Campo proibido pós-retrieval | Abort; 422 se auditável |
| Negativa RBAC | 403; LLM não chamado |
| `ALLOWED_FIELDS` ausente | `UndeclaredActionError` no deploy |

## Gates sugeridos

- `copilot-rbac-denial.spec.ts`
- `copilot-redaction.spec.ts`
- `copilot-audit-fail-closed.spec.ts`
- `copilot-isolation.spec.ts`
- `copilot-no-secret-path.spec.ts`
