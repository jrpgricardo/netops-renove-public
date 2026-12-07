# Implementation Plan: Copiloto IA de Consulta e Diagnóstico (Incremento 4)

**Branch**: `feature/inc4-copiloto-consulta-diagnostico` · **Data**: 2026-09-02 · **Spec**: [spec.md](./spec.md)

## Decisões PM (2026-09-02)

| Tema | Decisão |
|---|---|
| Retenção | 90 dias MVP; purge automatizado auditado |
| Leitor | `copilot.query` + domínio RBAC existente |
| LLM | Gateway desacoplado; adaptador OpenAI-compatible; mock CI; sem dados reais até DPA |
| Frescor | > 24 h cauteloso; > 7 d indisponível para conclusões operacionais |
| Modelos | Sem local/on-prem no Inc 4 |
| Escopo | Somente consulta; sem tool-use livre |

**Entrada**: assistente somente-leitura sobre dados já persistidos; RAG sobre views SQL autorizadas;
retrievers por domínio; gateway LLM desacoplado; envelope de resposta estruturado; `correlation_id`
por turno ligado à trilha fail-closed.

## Summary

O Incremento 4 entrega o **Copiloto Renove**: camada de consulta e diagnóstico em pt-BR que traduz
perguntas em linguagem natural para **recuperação estruturada** (não RAG livre sobre tabelas brutas),
sintetiza resposta via **adaptador LLM desacoplado** e devolve envelope com fatos citados, inferências
rotuladas, lacunas explícitas e recomendações **não executáveis**.

Fronteira fechada por construção: **sem OpenBao**, **sem worker**, **sem equipamento real/simulado**,
**sem rotas mutáveis**, **sem prompt bruto na trilha**. Contexto mínimo enviado ao provedor; política
de **não retenção para treinamento** quando o contrato do provedor permitir (ADR-0024).

Depende dos incrementos 1–3A (RBAC, RLS, auditoria, domínios device/connector/alert/sync).

## Technical Context

**Linguagem**: TypeScript 5.9 / Node 22 na camada web. Python worker **fora** do caminho do Copiloto.

**Novos componentes**:
- `lib/copilot/` — orquestrador, intent router, compositor de envelope, redação de contexto LLM
- `lib/copilot/retrievers/` — um retriever por domínio (ver abaixo)
- `lib/copilot/llm-gateway.ts` — adaptador único ao provedor externo (ADR-0024)
- Views PostgreSQL `copilot_v_*` — superfície RAG autorizada, mascarada, com RLS herdado
- Entidades `copilot_conversation`, `copilot_message`, `copilot_query_audit`
- Rotas `POST /api/copilot/query`, `GET /api/copilot/conversations[/{id}]`

**Armazenamento**: PostgreSQL — views somente-leitura para RAG; tabelas Copiloto com RLS org/ambiente.

**Provedor LLM**: externo via gateway HTTP; adaptador **`OpenAiCompatibleGateway`** preparado
(contrato OpenAI-compatible); **`MockLlmGateway`** em integração/CI. **Sem credenciais reais nem dados
reais** até DPA aprovado. **Sem modelos locais/on-prem** no Incremento 4. Sem fine-tuning no 4.

**Testes**: Vitest unit + integração (Testcontainers); suite contratual de envelope; isolamento org/ambiente;
redação/gitleaks; evaluators internos (amostra piloto).

### RAG — views autorizadas exclusivamente

O “RAG” do Copiloto **não** indexa documentos externos nem consulta tabelas base diretamente. Fluxo:

1. **Intent router** (heurística + classificador leve ou LLM estruturado) mapeia pergunta → domínios +
   entidades (hostname, IP, connector_id, sync_run_id, etc.).
2. **RBAC gate** — cada domínio exige ação declarada (`device.read`, `alert.read`, `sync.read`, …).
3. **Retriever SQL** consulta **somente** a view `copilot_v_<domínio>` correspondente, já com:
   - RLS ativo (`set_config` org/ambiente na transação)
   - colunas allowlisted (sem segredo, sem URL interna não autorizada, sem raw output sem permissão)
   - `observed_at` / frescor derivado de `updated_at` ou timestamp de domínio
4. **Chunking** — registros retornados viram “documentos” locais (JSON sanitizado) para síntese LLM;
   nunca dump integral de saída bruta por padrão.

| View | Fonte lógica | Pré-requisito RBAC |
|---|---|---|
| `copilot_v_device` | device + metadados reconciliação | `device.read` |
| `copilot_v_validation` | validation_attempt (categorias sanitizadas) | `device.read` |
| `copilot_v_discovery` | discovery / descoberta | `device.read` |
| `copilot_v_alert` | alertas persistidos | `alert.read` |
| `copilot_v_connector` | conector + último estado ADR-0017 | `connector.read` |
| `copilot_v_sync_run` | sync_run + sync_item resumo | `sync.read` |
| `copilot_v_reconciliation_candidate` | candidatos IP+site | `sync.read` ou `device.read` |
| `copilot_v_audit_summary` | agregados read-only de audit_log (sem PII/segredo) | `audit.read` |

**Proibido no caminho RAG**: OpenBao, Redis de segredo, chamada mTLS ao worker, GET live Nautobot/Oxidized,
qualquer tabela sem view `copilot_v_*` aprovada.

### Tool / query layer — retrievers estruturados

Cada retriever implementa contrato comum:

```typescript
interface CopilotRetriever {
  domain: CopilotDomain;
  requiredActions: RbacAction[];
  resolve(params: RetrieverParams, tx: DbTx, escopo: Escopo): Promise<RetrieverResult>;
}
```

| Retriever | Responsabilidade | Parâmetros típicos |
|---|---|---|
| `DeviceRetriever` | estado, origem, vínculo Nautobot, allowlist | hostname, ip, device_id |
| `ValidationRetriever` | última tentativa, veredito sanitizado, histórico curto | device_id, janela temporal |
| `DiscoveryRetriever` | descobertas recentes | device_id, site |
| `AlertRetriever` | alertas abertos/fechados, severidade | severidade, janela, device_id |
| `ConnectorRetriever` | saúde, última verificação, estado ADR-0017 | connector_id, tipo |
| `SyncRunRetriever` | último sync, contadores, erros categorizados | connector_id, sync_run_id |
| `ReconciliationRetriever` | fila candidatos, conflitos resumidos | status=pending |
| `AuditSummaryRetriever` | eventos recentes **sanitizados** por alvo | device_id, correlation_id |

Orquestrador executa retrievers em **paralelo limitado** (pool pequeno), agrega `RetrieverResult[]`,
aplica limite de tokens de contexto (truncagem por frescor/relevância) antes do gateway LLM.

### LLM gateway desacoplado (padrão ADR)

Adaptador único `LlmGateway` com implementações:
- `OpenAiCompatibleGateway` — preparado para produção/piloto; **ativado somente após DPA aprovado**
  (sem credenciais reais nem dados reais antes disso)
- `MockLlmGateway` — integração, contrato e **todos os gates CI** (nunca provedor real no pipeline)

**Fora do Incremento 4**: modelos locais/on-prem (opção ADR-0024 §3) — não implementar nem provisionar.

Responsabilidades do gateway:
- Prompt system fixo (pt-BR, regras Constitution V/VII)
- Recebe **apenas** JSON sanitizado de fatos + pergunta + instrução de envelope
- **Context minimization**: cap de tokens; raw output só se `device.raw_output.read` + redação
- **No training retention**: header/contrato `training=false` ou equivalente; ADR-0024 documenta provedor
- Timeout, retry idempotente por `correlation_id`, circuit breaker
- **Nunca** persiste prompt/resposta bruta no provedor além do necessário à inferência

### Envelope de resposta e correlação

Cada turno gera `correlation_id` (UUID v7) **antes** de qualquer retriever ou chamada LLM.

```json
{
  "answer": "markdown pt-BR",
  "facts": [{ "text": "...", "source": { "type": "device", "id": "...", "correlationId": null, "timestamp": "..." }, "permission": "device.read" }],
  "inferences": [{ "text": "...", "confidence": "media", "based_on": ["fact:0"] }],
  "unavailable": [{ "domain": "validation_raw", "reason": "permission_denied", "message": "..." }],
  "sources": [{ "type": "sync_run", "id": "...", "correlationId": "...", "timestamp": "..." }],
  "recommendations": [{ "text": "Verificar conector X", "rationale": "...", "executable": false }],
  "correlation_id": "...",
  "data_freshness": { "oldest_observed_at": "...", "stale_domains": [] }
}
```

**Auditoria fail-closed** (mesma transação ou sequência que garante consistência):
- Evento `copilot.query` com: actor, escopo, `correlation_id`, domínios consultados, outcome,
  contagem fatos/inferências — **sem** prompt completo, **sem** resposta bruta, **sem** segredo
- Negações RBAC: `authz.denied` ou `copilot.query` com outcome `denied`, sobrevivem à resposta HTTP
- `correlation_id` reutilizável na UI e em `GET /api/audit?correlation_id=`

Conversas: `conversation_id` agrupa turnos; cada mensagem referencia `correlation_id` do turno.

## Architecture diagram

```
┌─────────────┐     POST /api/copilot/query      ┌──────────────────────────────────┐
│  UI NOC     │ ───────────────────────────────► │  Copilot Orchestrator (web)      │
│  (pt-BR)    │ ◄─────────────────────────────── │  • correlation_id (turno)        │
└─────────────┘     envelope JSON + markdown      │  • RBAC decide() por domínio     │
                                                  │  • fail-closed audit             │
                                                  └───────────┬──────────────────────┘
                                                              │
                    ┌─────────────────────────────────────────┼─────────────────────────┐
                    │                                         │                         │
                    ▼                                         ▼                         ▼
         ┌──────────────────┐                    ┌──────────────────┐      ┌─────────────────┐
         │ Intent Router    │                    │ Retriever Pool   │      │ LlmGateway      │
         │ (domínios/entid.)│                    │ device           │      │ (adaptador ADR) │
         └────────┬─────────┘                    │ validation       │      │ context mínimo  │
                  │                              │ alert            │      │ no-train policy │
                  └──────────────────────────────│ connector        │────►│ timeout/circuit  │
                                                 │ sync_run         │      └────────┬────────┘
                                                 │ audit_summary    │               │
                                                 └────────┬─────────┘               │
                                                          │                         │
                                                          ▼                         │
                                                 ┌──────────────────┐               │
                                                 │ PostgreSQL       │               │
                                                 │ copilot_v_*      │               │
                                                 │ + RLS            │               │
                                                 │ copilot_* tables │               │
                                                 │ audit_log        │◄──────────────┘
                                                 └──────────────────┘         copilot.query
                                                                               (correlation_id)

  ╳ OpenBao   ╳ Worker/mTLS   ╳ Equipamento   ╳ Rotas mutáveis (sync/validate/promote)
```

## Constitution Check

| Princípio | Como o incremento respeita |
|---|---|
| **I · Segurança** | Sem segredo/cofre/worker no contexto LLM; views allowlisted; redação antes de envio; gitleaks |
| **II · Multitenant** | RLS em views `copilot_v_*` e tabelas Copiloto; testes org A ≠ org B |
| **III · Auditoria** | `copilot.query` fail-closed; trilha append-only; negação RBAC sobrevive resposta |
| **IV · Desacoplamento** | `LlmGateway` adaptador único; provedor trocável por ADR; sem chamada direta espalhada |
| **V · Humano no circuito** | Recomendações `executable: false`; sem POST embutido; IA prepara texto, humano decide agir |
| **VI · Observabilidade** | `correlation_id` por turno atravessa retrievers, LLM, resposta e `audit_log` |
| **VII · Interface NOC** | Fato/Inferência/Indisponível com rótulo textual; evidências com origem e frescor |
| **Qualidade** | Piso 90% em `lib/copilot/**`; suite contratual envelope; isolamento + redação |

## ADR proposals (0023+)

| ADR | Título | Decisão proposta |
|---|---|---|
| **ADR-0023** | RBAC do Copiloto — `copilot.query` e catálogo de fontes | Ação `copilot.query` separada; cada retriever declara ações de domínio necessárias; negação por padrão; matriz v1-4 |
| **ADR-0024** | Gateway LLM desacoplado e política de contexto | Adaptador único; provedor externo substituível; contexto mínimo + mascaramento; contrato no-train; mock para gates |
| **ADR-0025** | Views SQL `copilot_v_*` como superfície RAG autorizada | RAG somente sobre views versionadas; proibição de SQL ad-hoc/tabelas base; allowlist de colunas por view |
| **ADR-0026** | Envelope de resposta e auditoria `copilot.query` | Schema `facts/inferences/unavailable/sources/recommendations`; `correlation_id` por turno; campos proibidos na trilha |

## Project Structure

```
apps/web/lib/copilot/
  orchestrate.ts           fluxo query → retrievers → LLM → envelope + audit
  intent-router.ts         mapeamento pergunta → domínios
  envelope.ts              composição facts/inferences/unavailable
  llm-gateway.ts           interface + mock + provedor
  redact-context.ts        minimização e mascaramento pré-LLM
  retrievers/
    device.ts validation.ts alert.ts connector.ts
    sync-run.ts reconciliation.ts audit-summary.ts
apps/web/app/api/copilot/
  query/route.ts
  conversations/route.ts
  conversations/[id]/route.ts
db/migrations/
  0029_copilot_views.sql   copilot_v_* + tabelas conversa
specs/004-copiloto-consulta-diagnostico/
  contracts/product-api-v1-4.yaml
  contracts/rbac-matrix-4.md
  contracts/security-requirements.md
  ux-spec.md
  data-model.md
  tasks.md
docs/adr/
  0023-copiloto-somente-consulta.md
  0024-gateway-llm-desacoplado.md
  0025-views-rag-copiloto.md
  0026-envelope-auditoria-copiloto.md
```

## Fases de entrega

1. **ADRs + contratos** — 0023–0026, OpenAPI v1-4, matriz RBAC 4
2. **Modelo e views** — migração `copilot_v_*`, tabelas conversa, allowlists
3. **Testes primeiro** — envelope contratual, isolamento, redação, fail-closed audit
4. **Retrievers** — implementação por domínio com RBAC
5. **Gateway + orquestrador** — mock LLM; composição envelope
6. **UI Copiloto** — painel chat, rótulos Fato/Inferência/Indisponível, correlation_id visível
7. **Gates VM** — integração serial; evaluators piloto

## Riscos e pendências

- DPA no-train e credenciais reais: bloqueia piloto produção até PM/fornecedor aprovar; CI e gates
  usam apenas `MockLlmGateway` (sem dados reais).
- Latência p95 ≤ 15 s com provedor real: calibrar após piloto (mock passa gate CI).
- Indexação documentação externa (Confluence): incremento futuro — fora do 4.
- Ação assistida com formulário pré-preenchido: alinhada PRD, incremento posterior (Princípio V).
