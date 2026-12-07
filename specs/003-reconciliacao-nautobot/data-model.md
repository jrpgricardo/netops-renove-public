# Modelo de dados — Reconciliação com Nautobot (Incremento 3A)

Extensão do modelo do Incremento 2. Todas as entidades novas sob RLS pelo par organização+ambiente.

## Extensão de `device`

| Campo | Tipo | Notas |
|---|---|---|
| `nautobot_external_id` | text, nullable | ID estável no Nautobot; UNIQUE com `environment_id` onde não nulo |
| `origin` | text | `manual` \| `nautobot_import` (CHECK) |
| `inventory_state` | text | `pending_reconciliation` \| `reconciled` \| `conflict` |
| `nautobot_status` | text, nullable | status estrutural espelhado (somente leitura) |
| `last_synced_at` | timestamptz, nullable | último upsert via sync |

**Invariantes**:

- UNIQUE `(environment_id, nautobot_external_id)` onde `nautobot_external_id IS NOT NULL` e `archived_at IS NULL`
- Match automático só quando serial normalizado coincide (aplicação)
- Promoção não altera `validation_state` (ADR-0021)

## `sync_run`

Execução de sincronização (auditoria em lote).

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid, NOT NULL | |
| `connector_id` | uuid → `connector` | mesmo ambiente |
| `initiated_by` | uuid | usuário |
| `started_at`, `finished_at` | timestamptz | |
| `status` | text | `running`, `succeeded`, `failed`, `partial` |
| `summary` | jsonb | importados, vinculados, conflitos, erros, candidatos |
| `error_code` | text, nullable | falha global |

## `sync_item`

Item processado em uma execução (detalhe opcional; conflitos sempre individuais na trilha).

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid | |
| `sync_run_id` | uuid → `sync_run` | |
| `nautobot_external_id` | text | |
| `device_id` | uuid, nullable → `device` | após upsert/vínculo |
| `action` | text | `imported`, `updated`, `linked`, `skipped`, `conflict` |
| `detail` | jsonb, nullable | sanitizado |

## `reconciliation_candidate`

Fila de confirmação humana (IP + site).

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid | |
| `local_device_id` | uuid → `device` | `origin=manual` |
| `nautobot_external_id` | text | registro remoto candidato |
| `match_kind` | text | sempre `ip_site` no 3A |
| `status` | text | `pending`, `resolved`, `dismissed` |
| `resolved_by` | uuid, nullable | |
| `resolved_at` | timestamptz, nullable | |
| `resolution` | text, nullable | `link`, `keep_separate`, `dismiss` |

**Invariantes**:

- Um par local+remoto pendente por ambiente
- Resolução exige permissão `reconciliation.candidate.resolve`
- Evento de auditoria individual por resolução

## Eventos de auditoria (referência)

| Ação | Granularidade |
|---|---|
| `connector.sync.start` | Lote |
| `connector.sync.finish` | Lote (summary) |
| `sync.conflict.detected` | Individual |
| `device.reconcile` | Individual (promoção/vínculo) |
| `reconciliation.candidate.resolved` | Individual |
| Falhas sync/reconcile | Individual |
