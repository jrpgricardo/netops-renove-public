# Template — evidência sanitizada **SC-FTG-W** (F2 FortiGate lab · `address_object`)

**Copiar** para `f2-fortigate-YYYYMMDD.md` após sessão de escrita **autorizada**.  
**Não** reutilizar evidência **SC-FTG-R** (leitura) nem **SC-CML-IOSXE-W** / **SC-134**.

**Gate:** **SC-FTG-W**  
**Operação tipada:** **`address_object`**  
**Checklist prep:** `docs/runbooks/sc-ftg-w-f2-prep-checklist.md`  
**FR operação:** `docs/reports/2026-09-24-f2-fortigate-address-object-spec.md`  
**FR prep:** `docs/reports/2026-09-24-f2-fortigate-prep-spec.md`  
**Incremento F1 (pré-req):** `specs/0047-lab-fortios-leitura`

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DD |
| resultado | `pass` \| `fail` \| `aborted` \| `PENDING_*` |
| gate_id | `SC-FTG-W` |
| command_class | **`address_object`** |
| solicitante / created_by | ID NetOps |
| aprovador / approved_by | ID NetOps (**obrigatório** — `sod_policy=strict`) |
| executor / executed_by | ID NetOps com `automation.plan.execute` |
| sod_policy | **`strict`** |
| justification | texto lab (sem segredo / sem IP inventado) |
| janela | início–fim UTC (sem IPs) |
| auth_sessao_escrita | quem / quando (distinta de SC-FTG-R) |
| f2_forti_sessao_id | UUID sanitizado |
| correlation_id | UUID sanitizado create↔rollback↔checks |
| backup_ref | referência sanitizada pré-launch |
| vm_web_dev | `lab-a` |
| vm_awx_e2e | `netops-e2e-lab` |
| lab_vm | `netops-fortigate-lab` |
| device_name | ex. `fortigate-lab-ro` |
| credential_alias_write | **`fortigate-lab-write`** (nunca o valor) |
| credential_alias_ro | `fortigate-lab-ro` |
| lab_class | **`lab_fortios_address_object`** (≠ `simulador_fortios_policy` / ≠ policy HW legado) |
| object_name | parâmetro sessão (nome lógico) — **não** inventar no prep |
| address_type | parâmetro (ex. subnet/ip) — valor só na sessão |
| subnet_or_ip | parâmetro — **não** inventar no prep / evidência stub |
| vdom | `null` **ou** valor **somente** se preflight RO confirmar |
| ownership_comment | escopo rollback: **somente** o objeto criado nesta `correlation_id` |
| mutation_scope | create address object → delete mesmo objeto; **sem** attach policy/NAT/rota/intf/VDOM/user/cert |
| fluxo | create → RO present → rollback delete → RO absent |
| org_ambiente | labels lógicos |
| playbook_ida_slug | slug **homologado** address_object (≠ `lab-fortios-fw-policy` sim policy) |
| playbook_rollback_slug | slug **homologado** delete/rollback do mesmo objeto |
| content_hash_ida | 64 hex |
| content_hash_rollback | 64 hex |
| sc_ftg_r_ref | evidência RO PASS sanitizada |
| allowlist_write_status | `apply+remove` \| `proposta` \| `not_required` |
| backup_evidenciado | `sim` \| `não` |
| ro_verify_present | `pass` \| `fail` \| `n/a` |
| ro_verify_absent | `pass` \| `fail` \| `n/a` |

## VMs

| Papel | Hostname |
|-------|----------|
| Web / OpenBao / worker pré-pós | `lab-a` |
| AWX Lab — escrita HTTPS | `netops-e2e-lab` |
| Appliance FortiOS | `netops-fortigate-lab` |

## Proibido neste arquivo

Token FortiOS, senha, JWT, PEM, fingerprint TLS completo, IP/FQDN sensível, dump config, backup bruto, `.env`, VDOM/policy/subnet/IP inventados, attach a policy/NAT/rota.
