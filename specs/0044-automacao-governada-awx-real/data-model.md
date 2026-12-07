# Modelo de Dados — Incremento 6 / AWX Real (laboratório)

**Status**: Rascunho · **Data**: 2026-09-13 · **Versão**: 0.1
**Herdado**: `specs/0043-automacao-governada-corte-b/data-model.md`
**Numeração de migração**: indicativa (**0043+**). **Não aplicar** neste marco.

---

## Escopo

| Inclui | Não inclui |
|--------|------------|
| Extensão de `automation_playbook` (hash, homologação) | Valores de segredo / token AWX |
| `automation_awx_instance` (metadados) | IPs, hostnames, portas literais |
| Binding de inventário lab | Tabelas no worker |
| Registro de alinhamento / drift | Credential store do AWX |
| `lab_class` no alvo executável | `BYPASSRLS` / UPDATE na trilha |
| Novos `audit_log.action_type` | Hardware de produção |

Máquina de estados do plano e da execução: **inalterada** (Corte B). Este corte não cria
estado novo; cria **guardas** que impedem sair de `aprovado` sem alinhamento e sem alvo lab.

---

## Extensão: `automation_playbook`

| Coluna nova | Notas |
|-------------|--------|
| `content_hash` | SHA-256 do playbook Ansible homologado; sem o arquivo binário no PG |
| `homologation_status` | `rascunho` \| `homologado` \| `revogado` — só `homologado` executa |
| `rollback_playbook_id` | FK opcional para a compensação catalogada |
| `lab_only` | BOOL; neste incremento MUST ser `true` |

Regras herdadas permanecem: piloto vendor/classe, `rollback_declared` se risco alto,
`awx_job_template_id` não é credencial, versionamento por nova linha.

Publicar com `homologation_status=homologado` exige `content_hash` e template id
(D-6-07 **A**).

---

## Entidade: `automation_awx_instance`

Uma linha por par org+ambiente de **laboratório**. Sem URL com usuário/senha.

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `label` | nome operacional (não hostname) |
| `version_pin` | tag da imagem; preencher após D-6-12 |
| `callback_audience` | audience da claim; não é segredo |
| `status` | `declarada` \| `saudavel` \| `indisponivel` \| `desalinhada` |
| `last_health_at` | timestamptz |
| `updated_by`, `updated_at` | |

**Proibido**: coluna de token, senha, private key, `AWX_BASE_URL` com credencial.

`AWX_BASE_URL` e `AWX_TOKEN` continuam runtime (OpenBao / env do processo).

---

## Entidade: `automation_inventory_binding`

Liga um device NetOps **de laboratório** a um nome de inventário AWX.

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `device_id` FK | device existente |
| `lab_class` | `simulador_iosxe_vlan` \| `simulador_fortios_policy` |
| `inventory_name` | nome lógico no inventário estático (não IP) |
| `active` BOOL | |

Constraint: `lab_class` só nos dois valores do piloto. Device sem binding ativo →
`alvo_nao_laboratorio` no pré-check (FR-117).

---

## Entidade: `automation_playbook_alignment`

Snapshot do último gate de drift (não é cache de autorização: o launch **revalida**).

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `playbook_id` FK | |
| `instance_id` FK | `automation_awx_instance` |
| `template_found` BOOL | |
| `hash_matches` BOOL | |
| `inventory_lab_only` BOOL | |
| `result` | `alinhado` \| `awx_drift` \| `motor_indisponivel` |
| `checked_at` | |
| `checked_by` | usuário ou `system` |

Launch exige `result=alinhado` **na revalidação da transação**, não só neste snapshot.

---

## Extensão do pré-check (sem tabela nova de destino)

`runPrecheck` ganha, **depois** das guardas do Corte B e **antes** do cliente AWX:

1. playbook `homologado` + `lab_only`;
2. binding `lab_class` para cada alvo;
3. alinhamento template/hash/inventário.

Falha → 409 com código próprio; `recordAudit` na mesma transação; zero HTTP de launch.

---

## Extensão `audit_log.action_type` (somente-adição)

`automation.awx.health`, `automation.catalog.aligned`, `automation.catalog.drift`,
`automation.catalog.motor_unavailable`, `automation.execution.denied_lab`,
`automation.inventory.binding_updated`.

Allowlist de campos: ids, `result`, `lab_class`, `content_hash`. **Nunca** token, senha,
`credential_injection`, URL com credencial.

---

## Proibições

- Sem GRANT de `automation_*` ao worker.
- Sem persistir `extra_vars` com segredo.
- Sem IP/CIDR literal nas seeds versionadas (ADR-0036).
- Trilha somente-adição.

---

## Relação com o domínio existente

| Entidade | Relação |
|----------|---------|
| `automation_playbook` / `_execution` / `_plan` | Herdadas; FKs |
| `devices` | Só entram se binding lab ativo |
| `authorized_destination` | Continua obrigatória (ADR-0020) **e** insuficiente sozinha |
| `automation_vendor_write_limit` | Inalterado (piloto duas linhas) |
| `audit_log` | Novos action_type |
