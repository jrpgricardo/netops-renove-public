# Data model — Piloto lab RouterOS VLAN

**Status**: Planejamento W0 (D-7 ✅) · **Data**: 2026-09-15 · **Versão**: 0.1  
**Migração prevista (W1)**: `0045_piloto_lab_routeros_vlan.sql` (número final na
implementação — **não** criar arquivo SQL neste pacote de planejamento).

---

## Extensões sobre 0038 / 0043

### `automation_vendor_write_limit`

CHECK piloto passa a incluir:

```text
(cisco_ios_xe, vlan)
(fortios, firewall_policy)
(routeros, vlan)          -- NOVO
```

Deny-by-default inalterado: sem linha ou `allowed=false` → escrita negada.

### `forbid_automation_playbook_invalid_pilot()`

- `platforms` ⊆ `{cisco_ios_xe, fortios, routeros}`
- `command_class = vlan` ⇒ `cisco_ios_xe` **ou** `routeros` ∈ platforms
- `firewall_policy` ⇒ `fortios` (inalterado)

### `automation_inventory_binding.lab_class`

Acrescentar valor (D-7-02 **aprovado**):

```text
lab_routeros_vlan
```

Mantém: `simulador_iosxe_vlan`, `simulador_fortios_policy`.  
Simulador RouterOS write (**D-7-03 B** — opcional):

```text
simulador_routeros_vlan   -- opcional; não bloqueia piloto HW
```

### `automation_playbook`

Sem tabela nova. Linhas de catálogo (runtime, não fixture git com segredo):

| Campo | Valor ida (planejado) | Rollback |
|-------|--------------------|----------|
| slug | `lab-routeros-vlan` | `rollback-routeros-vlan` |
| command_class | `vlan` | `vlan` |
| platforms | `{routeros}` | `{routeros}` |
| lab_only | true | true |
| homologation_status | homologado (após gate) | homologado |
| rollback_playbook_id | FK → rollback | null |
| parameter_schema | bridge-vlan (D-7-05 B): bridge, vlan_id ∈ 3000–3010, tagged/untagged, state | vlan_id (+ bridge) |
| content_hash | sha256 do yml | sha256 |
| awx_job_template_id | lógico lab | lógico lab |

### Evidência de backup

Reusa `automation_device_backup_evidence` (0041). Sem mudança de schema.

### `automation_plan.sod_policy` (ADR-0039 — opção C)

| Campo | Definição |
|-------|-----------|
| Nome | `sod_policy` |
| Tipo | `text` NOT NULL · CHECK ∈ `{ lab_rbac, strict }` |
| Default INSERT | Definido **só pelo servidor** na criação |
| Mutabilidade | **Imutável** — nenhuma rota de UPDATE altera o valor |
| `lab_rbac` | Iff binding/`lab_class = lab_routeros_vlan` **e** par `(routeros, vlan)` |
| `strict` | Simuladores, outros vendors, produção, escopo indefinido/ambíguo (fail-closed) |

Constraint `ck_auto_aprovacao` (wave): permitir `approved_by = created_by` **somente** se
`sod_policy = 'lab_rbac'`.

Auditoria: `created_by` / `approved_by` / `executed_by` sempre; iguais ok sob `lab_rbac`.

### Sem novas entidades de segredo

Credencial permanece OpenBao; device.credential_id; bridge no launch.

---

## Diagrama lógico

```text
device (platform=routeros)
  ├─ credential → OpenBao
  ├─ authorized_destination + installation allowlist (ADR-0020)
  └─ automation_inventory_binding (lab_routeros_vlan)
        └─ inventory_name lógico AWX

automation_plan
  ├─ sod_policy = lab_rbac | strict   -- imutável; server-set na criação (ADR-0039)
  └─ execute → precheck → automation_playbook (routeros/vlan)
                 └─ AWX job + callback
                 └─ pós-check read-only
                 └─ rollback_playbook humano catalogado (D-7-07)
```

---

## Implicações TypeScript (W1+)

- `PILOT_VENDOR_CLASSES` += `{ vendor: "routeros", command_class: "vlan" }`
- `LAB_CLASSES` += `lab_routeros_vlan` (+ `simulador_routeros_vlan` se D-7-03 opcional)
- `normalizarVendor`: `mikrotik`/`routeros` → `routeros`
- `SafePlanParameters` (bridge-vlan): `vlan_id` ∈ 3000–3010, `name`, `state`, `bridge`,
  `tagged`/`untagged`
- Tipo `SodPolicy = "lab_rbac" | "strict"` em plano; helper `resolverSodPolicy(...)` só no create
