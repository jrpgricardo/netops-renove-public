# Template — evidência sanitizada F1 leitura CML / FortiGate (B-038)

**Copiar** para `b038-f1-<cml|forti>-YYYYMMDD.md` após sessão RO autorizada.  
**Não** usar para escrita F2. **Não** misturar com SC-134 / SC-134-R.

**Status atual**: F1 **Autorizado (lab)** sob Autonomia de Laboratório quando `.85`/`.86`
declarados; prioridade B-037 recomendada (D-F-11).  
**Plano**: `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`  
**Topologia**: `docs/runbooks/topologia-vms-netops.md` — **não** copiar endereços de bancada aqui.

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DD |
| alvo | `cml` \| `fortigate` |
| gate_id | ex. `SC-CML-R` \| `SC-FTG-R` (PM confirma **D-F-07**; sem D-CML-07 — ID órfão removido) |
| operational_state | terminal ou trilha — ver `specs/f1-lab-readiness-common/operational-states.md` |
| resultado | `pass` \| `fail` \| `aborted` \| `PENDING_AUTH` |
| auth_sessao_leitura | quem / quando (≠ escrita F2) |
| vm_netops | `lab-a` e/ou `netops-e2e-lab` (D-F-04) |
| lab_vm | `netops-cml-free` \| `netops-fortigate-lab` |
| device_id | UUID (após cadastro) |
| credential_alias_ro | nome lógico RO (nunca o valor) |
| auth_method | CML: JWT controller e/ou `ssh_*` nó; Forti: `api_token` |
| fingerprint_kind | `tls` |
| fingerprint_confirm | `sim` \| `não` (fail-closed se não) |
| vendor_platform | `cisco`/`ios-xe` \| `fortinet`/`fortios` |
| discovery_resumo | modelo/versão/serial **sem** IP/senha |
| allowlist_status | **`PROPOSED`** (default F1 — nunca auto-aplicada) \| `not_required` \| `applied_named_decision`+ID decisão PM |
| preflight_script | `scripts/f1/f1-ro-preflight.sh --gate <gate_id>` (dry-run) |
| preflight_verdict | `READY` \| `PENDING_AUTH` \| `MISSING_DEST` \| `MISSING_FINGERPRINT` \| `BLOCKED` |
| preflight_firewall_touched | **`false`** em dry-run (obrigatório) |
| cml_sub_alvo | só se `SC-CML-R`: `controller` \| `iosxe_node` \| `both` |
| mutation_observed | `não` esperado F1 |
| sod_policy | N/A em F1 (sem plano de escrita) |

## VMs

| Papel | Hostname |
|-------|----------|
| Web / prep (D-F-04) | `lab-a` e/ou `netops-e2e-lab` |
| Lab CML | `netops-cml-free` (só se `alvo=cml` e escopo PM) |
| Lab Forti | `netops-fortigate-lab` (**appliance** FortiOS — sem SSH `ubuntu@`, sem OpenBao local) |

**Proibidas** até nomeadas na auth: demais VMs NetOps; RB5009 / produção; escrita F2;
uso de `.85` e `.86` no mesmo ensaio sem escopo PM que nomeie ambos.

## Aceite mínimo (marcar na sessão)

- [ ] Preflight automação dry-run executado (`status`/`verify`) — veredicto registado acima  
- [ ] `preflight_firewall_touched=false` (dry-run não tocou iptables/nft)  
- [ ] Validate RO verde  
- [ ] Fingerprint confirm explícito (sem FP completo neste arquivo)  
- [ ] Discovery sanitizada  
- [ ] Zero mutação no lab (nós CML / config Forti)  
- [ ] Evidência arquivada sem segredo  

## Proibido neste arquivo

Senhas, JWT controller CML, API token FortiOS, usuário/senha SSH de nó, header
Bearer/Basic, `.env`, dumps OpenBao/PG, certificados/PEM/PKCS#12, fingerprint TLS
**completo**, IP/FQDN de bancada além do inventário oficial (e omitir se política local
exigir), serial Fortinet completo se política proibir, dump config, claims JWT de
callback, saída bruta de UI/API com segredo.

## Assinatura

- **Operador / PM auth:** ________________  
- **Data UTC:** ________  
- **Notas:** evidência F1 **leitura** CML/Forti; **não** autoriza F2 / SC-134 / hardware RO.
