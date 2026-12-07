# Modelo de dados — Copiloto IA (Incremento 4)

Extensão do modelo existente. Todas as entidades novas carregam `organization_id` + `environment_id`
e são cobertas por RLS (SR-001).

## Catálogo de fontes (referência lógica — não tabela)

Mapeamento retriever → ação RBAC → campos permitidos no contexto LLM:

| `source.type` | Ação RBAC | Campos permitidos (allowlist) |
|---|---|---|
| `device` | `device.read` | id, name, site, management_address, management_port, vendor_id, platform_id, serial_number, origin, inventory_state, validation_state, nautobot_external_id, created_at, updated_at, last_validated_at |
| `validation_attempt` | `device.read` | id, device_id, outcome, category, started_at, finished_at — **sem** raw_output |
| `validation_attempt.raw` | `device.raw_output.read` | category, excerpt redigido (max 2 KB), finished_at |
| `discovery_result` | `device.read` | id, device_id, kind, summary, observed_at |
| `alert` | `alert.read` | id, severity, status, title, first_seen_at, resolved_at, correlation_id |
| `connector` | `connector.read` | id, kind, base_url (host only), status, last_check_at — **sem** credencial |
| `sync_run` | `sync.read` | id, connector_id, status, summary JSON sanitizado, started_at, finished_at |
| `sync_item` | `sync.read` | id, sync_run_id, action, nautobot_external_id, device_id, outcome |
| `reconciliation_candidate` | `sync.read` | id, status, local_device_id, nautobot_external_id, created_at |
| `audit_event` | `audit.read` | id, action, outcome, target_type, target_id, occurred_at, correlation_id — params via allowlist audit |

**Nunca** no contexto LLM: password, token, community, private key, `raw_output` integral, body de
credencial, claim assinada, path OpenBao.

## Catálogo de fontes (`copilot_source_catalog`)

Tabela de referência versionada (seed/migração) — mapeia domínio → ação RBAC → view SQL:

| `domain` | `rbac_action` | `view_name` |
|---|---|---|
| device | `device.read` | `copilot_v_device` |
| validation | `device.read` | `copilot_v_validation` |
| validation_raw | `device.raw_output.read` | `copilot_v_validation_raw` |
| discovery | `device.read` | `copilot_v_discovery` |
| alert | `alert.read` | `copilot_v_alert` |
| connector | `connector.read` | `copilot_v_connector` |
| sync | `sync.read` | `copilot_v_sync_run` |
| candidate | `sync.read` | `copilot_v_reconciliation_candidate` |
| audit_summary | `audit.read` | `copilot_v_audit_summary` |

Retrievers consultam **somente** `view_name` allowlisted (ADR-0025).

## Views RAG (`copilot_v_*`)

Views somente-leitura com colunas allowlisted — ver `plan.md` tabela completa. Herdam RLS; proibido
SELECT direto em tabelas base no caminho Copiloto.

## Entidades novas

### `copilot_conversation`

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `organization_id` | uuid FK | RLS |
| `environment_id` | uuid FK | RLS |
| `user_id` | uuid FK | dono da conversa |
| `title` | text nullable | resumo sanitizado (opcional, gerado) |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |
| `archived_at` | timestamptz nullable | soft delete |

**Invariantes**

- Usuário só lista conversas próprias no escopo ativo (RLS + filtro `user_id`).
- Conversa arquivada não aceita novas mensagens.

### `copilot_message`

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `conversation_id` | uuid FK | |
| `organization_id` | uuid FK | denormalizado p/ RLS |
| `environment_id` | uuid FK | |
| `role` | text | `user` \| `assistant` \| `system` |
| `content_markdown` | text | sanitizado; assistant sem prompt bruto |
| `envelope_json` | jsonb nullable | fatos/inferências/sources (assistant) |
| `correlation_id` | uuid | liga à auditoria |
| `created_at` | timestamptz | |

**Invariantes**

- `envelope_json` MUST passar schema Zod antes de persistir.
- Mensagens `user` não persistem anexos binários neste incremento.

### `copilot_query_audit`

Registro denormalizado para métricas e investigação (espelha evento de trilha, não substitui).

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `organization_id` | uuid | |
| `environment_id` | uuid | |
| `user_id` | uuid | |
| `correlation_id` | uuid UNIQUE | |
| `domains_requested` | text[] | ex.: `{device,alert}` |
| `domains_granted` | text[] | após RBAC |
| `outcome` | text | `sucesso` \| `negado` \| `erro` |
| `latency_ms` | int | |
| `token_count_in` | int nullable | agregado gateway |
| `token_count_out` | int nullable | |
| `created_at` | timestamptz | |

## RLS

Políticas espelham padrão Inc 2/3A:

```sql
-- exemplo conceitual
USING (organization_id = current_setting('app.current_org')::uuid
   AND environment_id = current_setting('app.current_env')::uuid)
```

`copilot_message` herda escopo via join a `copilot_conversation` ou colunas denormalizadas.

## Auditoria (trilha existente)

Nova ação: `copilot.query` — lista allowlist de params:

| Campo permitido | Exemplo |
|---|---|
| `conversation_id` | uuid |
| `correlation_id` | uuid |
| `domains_granted` | array string |
| `outcome` | sucesso/negado |
| `latency_ms` | number |

**Proibido** na trilha: pergunta literal completa se contiver PII não mascarada — persistir hash +
comprimento ou versão redigida.

## Retenção (decisão PM 2026-09-02)

| Política | Valor MVP |
|---|---|
| TTL conversas/mensagens | **90 dias** desde `created_at` |
| Configurável por org | **Fora do MVP** — backlog B-022 |
| Descarte | Job automatizado (scheduler/retention); evento auditado sanitizado |
| Conteúdo purgado | Mensagens + metadados; **sem** exportação prévia na aplicação |

Invariante: purge respeita RLS; roda com papel administrativo fora da app ou rotina documentada em
runbook — alinhado a `lib/retention` e spec FR-013.

## Frescor (limiares MVP)

| Idade do dado | Comportamento Copiloto |
|---|---|
| ≤ 24 h | Normal |
| > 24 h e ≤ 7 d | `staleWarning`; recomendações cautelosas |
| > 7 d | `unavailable[]` para conclusões operacionais |

## Campos Nautobot reconciliados (exposição)

Somente leitura de colunas já materializadas localmente pós-sync 3A:

- `nautobot_external_id`, `name`, `site`, `serial_number`, `inventory_state`, `origin`
- Metadados de sync: contadores em `sync_run.summary`, status candidato

Sem consulta HTTP ao Nautobot no Copiloto.
