# ADR-0023 — Copiloto somente consulta

**Status**: Aceita · **Data**: 2026-09-02 · **Aceite**: 2026-09-02 · **Escopo**: Incremento 4
**Origem**: PRD §8; Constitution Princípios I, III, V e VII; família ADR-0016/0019/0022

## Contexto

A plataforma acumula dados operacionais autorizados (dispositivos, validações, alertas, conectores,
sync Nautobot). O PRD prevê assistente de IA com recuperação de contexto e evidências.

ADR-0016 e ADR-0019 fecharam explicitamente leitura para "assistente de IA". ADR-0022 estabeleceu o
padrão **somente-leitura** com guardas antes de acesso externo. O Copiloto herda esse padrão para
**toda** recuperação, incluindo banco e provedor LLM.

A Constitution proíbe segredos no contexto IA (Princípio I) e exige humano no circuito para escrita
(Princípio V). Rota publicada sem célula na matriz é rota morta (ADR-0009).

## Opções consideradas

1. **Tool-use livre** sobre APIs internas — flexível; risco de mutação e injection.
2. **Retrievers fixos + RBAC** antes de SQL/views — previsível, auditável.
3. **RAG sem guardas** — confiar em filtro pós-resposta.

## Decisão

Adotar opção 2: **Copiloto somente consulta** com retrievers/views declarados (`copilot_v_*`, ADR-0025)
e registry deny-by-default.

### Guardas — nesta ordem, todos antes de invocar o provedor LLM

1. **RBAC** — chamador tem `copilot.query` (e `copilot.conversation.read` para histórico).
2. **Tenant** — escopo fixado com `set_config(..., true)`; org da sessão.
3. **Ambiente** — apenas ambiente ativo.
4. **Registry** — só retrievers/views na allowlist versionada; ausência = negada.
5. **RBAC por fonte** — cada chunk exige ação de leitura (`device.read`, `alert.read`, …); chunk negado
   vai para `unavailable[]` sem vazar cross-tenant.
6. **Redação** — `lib/copilot/redact-context.ts` remove campos proibidos (ver
   `contracts/security-requirements.md`); falha aborta consulta.
7. **Auditoria** — evento `copilot.query` gravado **antes** da chamada LLM; falha impede consulta
   (fail-closed, HTTP 503); provedor **não** é invocado.

**Nenhum token** é enviado ao LLM antes do passo 7 concluir com sucesso.

### Limites

| Limite | Regra |
|---|---|
| Escrita | Nenhuma — sem import de `secret-bridge`; sem rotas mutáveis |
| Segredos | Sem valor, vault_path, raw output não autorizado |
| Provedor LLM | Só contexto redigido; sem cookie/JWT/session |
| Resposta | Envelope ADR-0026; hipóteses rotuladas (Constitution VII) |
| Histórico | Threads próprias no par org/ambiente; gestor não lê threads alheias |

### Retrievers v1 (somente leitura)

| Retriever | RBAC mínimo |
|---|---|
| device / validation / discovery | `device.read` |
| alert | `alert.read` |
| connector | `connector.read` |
| sync_run / candidate | `sync.read` |
| audit_summary | `audit.read` |
| raw-output (opt-in) | `device.raw_output.read` + redação dedicada |

### O que NÃO autoriza

- Terceiro caminho de leitura de segredo (ADR-0016/0019).
- Worker/OpenBao no caminho Copiloto (ADR-0010).
- Disparo autônomo de escrita.
- Prompt/resposta LLM integral na trilha — só metadados allowlisted.

## Consequências

- Ações `copilot.query`, `copilot.conversation.read` na matriz 4.
- `lib/copilot/` sem import de secret-bridge; teste de varredura reprova.
- Piso 90% em `lib/copilot/**`.

## Rastreabilidade

- spec 004 SR-001–SR-015 · ADR-0024 · ADR-0025 · ADR-0026
- Constitution I, III, V, VII · ADR-0009
