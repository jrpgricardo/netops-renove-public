# ADR-0024 — Gateway LLM desacoplado

**Status**: Aceita · **Data**: 2026-09-02 · **Aceite**: 2026-09-02 · **Escopo**: Incremento 4
**Origem**: Constitution Princípio IV; decisão PM 2026-09-02

## Contexto

O Copiloto precisa sintetizar respostas em pt-BR. Acoplar SDK na aplicação dificulta substituição e
auditoria de conformidade (DPA, no-train).

## Opções consideradas

1. **SDK OpenAI embutido** em `apps/web` — acoplado.
2. **Gateway HTTP + adaptador OpenAI-compatible** — desacoplado.
3. **Modelo local on-prem** — fora do Incremento 4 (decisão PM).

## Decisão

Adotar opção 2: **`lib/copilot/llm-gateway.ts`** com implementações:

| Implementação | Uso |
|---|---|
| `MockLlmGateway` | CI, integração, e qualquer ambiente **sem** chave |
| `OpenAiCompatibleGateway` | Quando `NETOPS_LLM_API_KEY` / `COPILOT_LLM_API_KEY` está no ambiente |

### Regras (atualizado 2026-11-29 — instalação interna Renove)

- **Mock no CI** — nunca chamada HTTP a provedor real nos gates (fábrica sem chave).
- **Sem credencial** no repositório, `.env` versionado ou logs.
- **Chave só em ambiente/cofre**; gateway injeta server-side.
- Sem chave → fallback automático para `MockLlmGateway` (comportamento estável).

### Contrato mínimo

Request: `model`, `messages[]`, `max_tokens`, header `X-Correlation-Id`.

Response: `content`, `usage`.

Timeout 30 s; fail graceful pt-BR.

## Consequências

- Ativação por presença de chave de ambiente (não por flag de produto).
- Métricas token em `copilot_query_audit`.

## Rastreabilidade

- SR-003 spec 004 · ADR-0023
