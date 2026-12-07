# Modelo de dados — Cadastro e Validação de Dispositivos (Incremento 2)

Entidades novas sob RLS pelo par organização+ambiente, salvo catálogo global.

## Catálogo global (seed versionado)

### `vendor`

| Campo | Tipo | Notas |
|---|---|---|
| `id` | text, PK | ex.: `cisco`, `fortinet`, `juniper`, `mikrotik` |
| `name` | text | exibição |
| `catalog_version` | integer | incrementado quando seed muda |

### `platform`

| Campo | Tipo | Notas |
|---|---|---|
| `id` | text, PK | ex.: `ios-xe`, `fortios`, `junos`, `routeros` |
| `vendor_id` | text → `vendor` | |
| `device_type` | text | `switch`, `router`, `firewall`, … |
| `auth_methods` | text[] | subset de `ssh_password`, `ssh_key`, `api_token` |
| `discovery_profile` | text | referência ao parser no worker |
| `implementation_phase` | text | `A` ou `B` — Fase B pode ter coleta limitada até entrega |
| `catalog_version` | integer | |

**Visibilidade**: global à instalação; UI não expõe quais orgs usam qual plataforma.

## `authorized_destination`

Lista por par (FR-024–FR-028, ADR-0020).

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid, NOT NULL | |
| `kind` | text | `host`, `prefix`, `domain` |
| `value` | text | IP, CIDR ou padrão DNS |
| `priority` | integer | desempate auxiliar; especificidade calculada |
| `created_at`, `created_by` | | auditado |

**Invariantes**: lista vazia no ambiente = nenhum destino. CIDR válido. Domínio sem credencial embutida.

## `device`

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid, NOT NULL | |
| `name` | text | |
| `management_address` | text | host ou FQDN |
| `management_port` | integer | default por plataforma (22/443) |
| `vendor_id`, `platform_id` | text → catálogo | |
| `site` | text | |
| `operational_unit_id` | uuid, nullable | unidade arquivada → device permanece; filtro na UI |
| `tags` | text[] | |
| `origin` | text | sempre `manual` neste incremento |
| `inventory_state` | text | `pending_reconciliation` |
| `validation_state` | text | ADR-0021: `not_validated`, `validation_required`, `validating`, `validated`, `stale` |
| `credential_id` | uuid, nullable → `credential` | **mesmo ambiente** |
| `credential_version_at_validation` | integer, nullable | último sucesso |
| `last_validated_at` | timestamptz, nullable | |
| `archived_at` | timestamptz, nullable | sem DELETE (FR-006) |
| `known_host_fingerprint` | text, nullable | último sucesso — host identity |

**Invariantes**:

- UNIQUE `(environment_id, management_address, management_port)` onde `archived_at IS NULL`
- FK composta credencial `(id, org_id, environment_id)`
- `CHECK` endereço sem credencial embutida

## `validation_attempt`

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid | |
| `device_id` | uuid → `device` | |
| `initiated_by` | uuid | |
| `started_at`, `finished_at` | timestamptz | |
| `auth_method` | text | |
| `credential_version` | integer | |
| `resolved_addresses` | inet[] | fixados na conexão |
| `verdict` | text | onze categorias ADR-0021 ou `interrupted` |
| `duration_ms` | integer | |
| `sanitized_error` | text, nullable | |
| `job_jti` | text | correlação com Redis |
| `device_snapshot_version` | integer | versão lógica do cadastro no disparo |
| `correlation_id` | text | |

Retenção: `scope_kind = validation_attempt` em `retention_policy`.

## `discovery_result`

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `validation_attempt_id` | uuid → `validation_attempt` | só após `success` |
| `reported_hostname` | text, nullable | |
| `reported_vendor`, `reported_model` | text, nullable | |
| `os_version` | text, nullable | |
| `serial_number` | text, nullable | gancho Nautobot Inc 3 |
| `uptime_seconds` | bigint, nullable | |
| `interface_count` | integer, nullable | |
| `partial` | boolean | descoberta parcial vs limitação plataforma |
| `collected_at` | timestamptz | |

## `discovery_raw` (opcional, retención curta)

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `discovery_result_id` | uuid | |
| `content_redacted` | text | mascarado (R9) |
| `retention_until` | timestamptz | SR-004 |

Acesso: permissão `device.raw_output.read` — mais restrita que `device.read`.

## `device_field_adoption`

Registro de adoção explícita (FR-021).

| Campo | Tipo |
|---|---|
| `device_id`, `field_name`, `previous_value`, `new_value`, `adopted_by`, `adopted_at` |

## O que NÃO guardamos

- Valor de credencial
- Saída bruta sem redação
- Referência Nautobot (Incremento 3)
