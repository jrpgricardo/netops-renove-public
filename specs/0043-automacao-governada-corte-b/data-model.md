# Modelo de Dados — Incremento 5 / Corte B (Automação Governada · Execução)

**Status**: Aprovado pelo PM · **Data**: 2026-09-11 · **Versão**: 1.0  
**Aprovação**: Ricardo — D-5-B-01…10  
**Herdado**: `specs/0042-automacao-governada-corte-a/data-model.md`

Numeração de migração é **indicativa**. Não aplicar neste marco.

---

## Escopo

| Inclui | Não inclui |
|--------|------------|
| Extensão de estados de `automation_plan` pós-`aprovado` | LLM payload, tickets ITSM |
| `automation_playbook` (catálogo tipado) | Credenciais / valores de segredo |
| `automation_execution` + eventos de job AWX | IPs ou hostnames de laboratório |
| `automation_change_window` | Tabelas no worker |
| `automation_vendor_write_limit` (piloto fechado) | Segundo cofre no AWX (D-5-B-10 **A**) |
| Novos `audit_log.action_type` | `BYPASSRLS` / UPDATE/DELETE na trilha |

---

## Herança do Corte A (não reabrir)

- `plan_structured` imutável após criação (D-5-07). Regenerar = novo plano.
- Terminais Corte A `reprovado` / `expirado` / `cancelado` permanecem sem execução.
- `aprovado` deixa de ser terminal **neste corte**: passa a origem da execução.
- Worker sem acesso a `automation_*` (ADR-0010 / ADR-0030).
- **B-027**: API de leitura para `leitor` omite `intent_text` (campo permanece no banco).

---

## Máquina de estados — plano (pós-Corte A)

```
… (Corte A) → aprovado
                 │
                 ├──[executar ok]──→ em_execucao
                 │                      ├──→ executado          (pós-checagem ok)
                 │                      ├──→ executado_parcial  (Constitution V)
                 │                      ├──→ falhou
                 │                      ├──→ pos_checagem_falhou
                 │                      └──→ cancelado_execucao
                 └──[rollback]──→ (via automation_execution compensatória)
```

`aprovado` → estados de execução **somente** via `automation_execution`.
Terminais de execução não voltam a `rascunho`.

---

## Entidade: `automation_playbook`

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `slug` | único no par |
| `name`, `purpose` | texto operacional |
| `playbook_type` / `command_class` | **Piloto**: somente `vlan` \| `firewall_policy` (D-5-B-06) |
| `platforms[]` | **Piloto**: somente `cisco_ios_xe` e/ou `fortios` |
| `risk` | `baixo` \| `medio` \| `alto` |
| `parameter_schema` JSONB | JSON Schema; sem segredos |
| `precheck_ids[]`, `postcheck_ids[]` | D-5-B-07 **A**: playbook + allowlist + backup |
| `rollback_declared` BOOL | obrigatório `true` se `risk=alto` |
| `rollback_mode` | `automatico` \| `humano` — D-5-B-04 **C** |
| `rollback_conditions` TEXT | |
| `awx_job_template_id` | id no AWX — **não** é credencial |
| `active` BOOL | |
| `version` INT | imutável por linha; nova versão = nova linha |
| `created_by`, `created_at`, `updated_at` | publish só `admin_plataforma` |

Constraint de piloto: `(platform, command_class)` ∈  
`{ (cisco_ios_xe, vlan), (fortios, firewall_policy) }` — qualquer outro → 422 na publicação.

Proibição: CLI livre, extra_vars com senha, job template fora do catálogo.

---

## Entidade: `automation_change_window`

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `starts_at`, `ends_at` | timestamptz |
| `justification` TEXT NOT NULL | |
| `risk_scope` | riscos cobertos |
| `rollback_plan_ref` | texto ou FK de playbook de rollback |
| `created_by` | |

**Escrita** fora da janela → `409 fora_da_janela` (D-5-B-03 **A**).  
**Exceção**: rollback com `rollback_mode=automatico`, após `pos_checagem_falhou` de execução ativa, MAY correr fora da janela (auditado).

Ticket/ITSM: **não persistir** neste corte.

---

## Entidade: `automation_execution`

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `plan_id` FK | plano `aprovado` |
| `playbook_id` FK | catálogo |
| `window_id` FK | obrigatório na ida; rollback automático fora da janela documentado |
| `status` | enum abaixo |
| `awx_job_id` | id externo; sem URL com segredo |
| `correlation_id` | Constitution VI |
| `requested_by` | quem pediu (papel execute) |
| `executed_by` | MUST ≠ `plan.created_by` (D-5-B-02 **B**) |
| `compensates_execution_id` | rollback aponta à ida |
| `precheck_result`, `postcheck_result` JSONB | mascarados |
| `partial_targets` JSONB | concluídos / falhos / não iniciados |
| `started_at`, `finished_at` | |
| `timeout_at` | **now + 30 min** (D-5-B-08) |
| `cml_ssh_known_host_entry` | linha known_hosts conferida no launch CML; fora da resposta da API |

Enum `status`: `enfileirado`, `precheck`, `em_execucao`, `pos_checagem`, `sucesso`,
`sucesso_parcial`, `falhou`, `pos_checagem_falhou`, `cancelado`, `rollback_pendente`,
`rollback_em_execucao`, `rollback_concluido`, `rollback_falhou`.

`sucesso_parcial` MUST NOT ser gravado como `sucesso`.  
Evidências retidas **90 dias** (D-5-B-08); política de descarte fora da app.

---

## Entidade: `automation_vendor_write_limit`

| Coluna | Notas |
|--------|--------|
| `id` UUID PK | |
| `org_id`, `environment_id` | RLS |
| `vendor` | **Piloto**: `cisco_ios_xe` \| `fortios` |
| `command_class` | **Piloto**: `vlan` \| `firewall_policy` |
| `allowed` BOOL | default implícito = negado se linha ausente |
| `updated_by`, `updated_at` | auditado |

Linhas permitidas no piloto (semente esperada):

| vendor | command_class | allowed |
|--------|---------------|---------|
| `cisco_ios_xe` | `vlan` | true |
| `fortios` | `firewall_policy` | true |

Qualquer outra combinação = negado (`policy_conflict` / `limite_fornecedor`).  
Lista vazia = **nenhuma** escrita.

---

## Extensão `audit_log.action_type` (somente-adição)

`automation.catalog.published`, `automation.execution.denied`, `automation.execution.started`,
`automation.execution.callback`, `automation.execution.cancelled`, `automation.execution.completed`,
`automation.execution.partial`, `automation.rollback.started`, `automation.rollback.completed`,
`automation.window.created`, `automation.vendor_limit.updated`,
`automation.secret_access` (W6 · secret-bridge de launch; metadados só — D-5-B-10 A).

Campos persistidos: allowlist por ação. Nenhum valor de segredo.

---

## Proibições no modelo

- Sem coluna de senha, token, private key ou config bruta de credencial.
- Sem `org_id` confiável vindo de callback: escopo só da claim/mTLS.
- Worker: zero GRANT / tabela / VIEW em `automation_*`.
- Trilha: sem UPDATE/DELETE na aplicação.
- Playbook inativo ou fora do piloto vendor/classe: não executável.

---

## Relação com domínio existente

| Entidade | Relação |
|----------|---------|
| `automation_plan` | FK obrigatória na execução |
| `devices` | alvos; allowlist ADR-0020 |
| `authorized_destination` | camada 2 |
| `audit_log` | novos action_type |
| `connectors` | nenhuma escrita Nautobot/Oxidized neste corte |
