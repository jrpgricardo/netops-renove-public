# Matriz de permissão — Incremento 4

Extensão de [packages/contracts/rbac-matrix.md](../../../packages/contracts/rbac-matrix.md).
Célula ausente = negação por padrão (ADR-0009).

| Ação | admin_plataforma | gestor | engenheiro | analista_noc | leitor |
|---|---|---|---|---|---|
| `copilot.query` — envia pergunta; dispara retrievers permitidos | ✔ | ✔ | ✔ | ✔ | ✔ |
| `copilot.conversation.read` — lê histórico próprio no escopo | ✔ | ✔ | ✔ | ✔ | ✔ |
| `copilot.feedback` — thumbs / correção (T634); sem mutação de equipamento | ✔ | ✔ | ✔ | ✔ | ✔ |

## Implicações de auditoria

Eventos (não são células RBAC — não entram na paridade rota↔matriz):

- copilot.query — **antes** do LLM; campos allowlist: correlation_id, conversation_id, domains_granted, outcome, latency_ms
- authz.denied — RBAC negado; campos allowlist: action_attempted, reason

Fail-closed: falha ao persistir copilot.query → 503; LLM não invocado.

## Notas

- `copilot.query` **não substitui** ações de domínio — retrievers ainda exigem `device.read`,
  `alert.read`, `sync.read`, etc. Perfil com `copilot.query` mas sem `device.read` recebe resposta
  com domínio dispositivo em `unavailable[]`.
- **Leitor** pode usar `copilot.query` e `copilot.conversation.read`; retrievers continuam
  limitados pelo RBAC de domínio (`device.read`, `alert.read`, etc.) — domínio sem permissão
  aparece em `unavailable[]`, não vaza dados.
- Recomendações do Copiloto não criam ações RBAC novas — são texto.
- `device.raw_output.read` continua gate separado para trechos redigidos (ADR-0023).
- Escrita, sync, validate, promote: **nenhuma ação Copiloto** — fora do produto no Inc 4.

## Rotas publicadas ↔ ações

| Rota | Ação |
|---|---|
| `POST /api/copilot/query` | `copilot.query` |
| `GET /api/copilot/conversations` | `copilot.conversation.read` |
| `GET /api/copilot/conversations/{id}` | `copilot.conversation.read` |
| `POST /api/copilot/feedback` | `copilot.feedback` |

## Domínios de retriever ↔ ações de leitura (referência)

| Domínio | Ação mínima |
|---|---|
| dispositivo / validação / descoberta | `device.read` |
| saída bruta redigida (`validation_raw`) | `device.raw_output.read` |
| alerta | `alert.read` |
| conector | `connector.read` |
| sync / candidatos | `sync.read` |
| auditoria resumida | `audit.read` |
