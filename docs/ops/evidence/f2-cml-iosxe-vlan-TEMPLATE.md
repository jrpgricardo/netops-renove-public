# Template — evidência sanitizada **SC-CML-IOSXE-W** (F2 VLAN lab IOS-XE CML)

**Copiar** para `f2-cml-iosxe-vlan-YYYYMMDD.md` após sessão de escrita **autorizada**.  
**Não** reutilizar evidência **SC-CML-IOSXE-R** (leitura) nem **SC-134** (RouterOS).

**Gate:** **SC-CML-IOSXE-W** (≠ SC-CML-IOSXE-R · ≠ SC-CML-R controller · ≠ SC-134)  
**Checklist:** `docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md`  
**Escopo FR:** `docs/reports/2026-09-22-f2-cml-iosxe-vlan-spec.md`  
**Incremento F1 (pré-req):** `specs/0046-lab-cml-iosxe-leitura`

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DD |
| resultado | `pass` \| `fail` \| `aborted` \| `PENDING_AUTH` |
| gate_id | `SC-CML-IOSXE-W` |
| cml_sub_alvo | `iosxe_node` |
| solicitante / created_by | ID NetOps |
| aprovador / approved_by | ID NetOps (**obrigatório** — `sod_policy=strict`) |
| executor / executed_by | ID NetOps com `automation.plan.execute` |
| sod_policy | **`strict`** (fixo — **nunca** `lab_rbac` neste gate) |
| janela | início–fim UTC (sem IPs) |
| auth_sessao_escrita | quem / quando (distinta de SC-CML-IOSXE-R) |
| t1265_sessao_id | UUID sanitizado (após pré-voo; antes do 1º launch) |
| t1265_sessao_utc | início–fim UTC da sessão API |
| vm_web_dev | `lab-a` |
| vm_awx_e2e | `netops-e2e-lab` |
| lab_vm | `netops-cml-free` |
| device_id | UUID NetOps |
| device_name | ex. `iosxe-ro-lab` |
| credential_alias_write | **`cml-iosxe-lab-write`** (nunca o valor) |
| credential_alias_ro | `cml-iosxe-lab-ro` (retida; não usada no launch WRITE) |
| credential_kind | catálogo homologado (ex. `ssh_password` / método WRITE distinto) |
| lab_class | **`lab_cml_iosxe_vlan`** |
| vlan_id_faixa_lab | **3100–3110** (documentar IDs usados por tentativa — sem outras faixas) |
| org_ambiente | labels lógicos |
| playbook_ida_slug | slug **HW** nó real (≠ simulador HTTP) |
| playbook_rollback_slug | slug **HW** rollback catalogado |
| content_hash_ida | 64 hex **HW** (≠ hash simulador legado) |
| content_hash_rollback | 64 hex **HW** |
| target_em_git_ou_ui | `não` (obrigatório) |
| sc_cml_iosxe_r_ref | arquivo evidência RO PASS (sanitizado) |
| allowlist_write_status | `apply+remove` \| `proposta` \| `not_required` |
| preflight_firewall_touched | `sim`/`não` · tags finais = 0 |
| backup_evidenciado | `sim` \| `não` (fail-closed se não) |
| ro_origem | somente `.82` (pré/pós-check) |
| write_origem | somente `.81` (AWX HTTPS) |

## VMs

| Papel | Hostname |
|-------|----------|
| Web / OpenBao / secret-bridge / worker pré-pós | `lab-a` (`.82`) |
| AWX Lab — escrita HTTPS | `netops-e2e-lab` (`.81`) |
| Topologia CML | `netops-cml-free` (`.85`) — **≠** writer SSH Ubuntu |

**Proibidas** até nomeadas na auth: produção · RB5009 fora de SC-134 dedicado · Forti `.86` paralelo · faixa VLAN RouterOS **3000–3010**.

## Escopo

- Escrita VLAN lab no nó IOS-XE CML: `vlan_id` ∈ **3100–3110**.
- Par `(cisco_ios_xe, vlan)` · **`lab_class=lab_cml_iosxe_vlan`** · **`sod_policy=strict`**.
- Meta: **3 idas verdes + 1 rollback** catalogado.
- SC-CML-IOSXE-R **não** conta para 3+1.
- Target/IP **nunca** neste arquivo.

## Pré-condições

| Item | pass/fail/skip | Nota sanitizada |
|------|----------------|-----------------|
| SC-CML-IOSXE-R PASS | | ref evidência RO |
| Alias WRITE `cml-iosxe-lab-write` | | só alias |
| `sod_policy=strict` + SoD pessoas | | ≠ lab_rbac |
| Faixa VLAN 3100–3110 ack | | D-CML-06 |
| Janela + backup offline | | |
| Playbook HW hash registrado | | ≠ simulador :8490 |
| Allowlist WRITE trap | | tags distintas de RO/SC-134 |
| Sessão T1265 API | | após pré-voo |
| Live precheck | | |

## Tentativas (3+1)

| # | tipo | vlan_id | plan_id / exec_id | pré-check | resultado ida | pós-check | nota |
|---|------|---------|-------------------|-----------|---------------|-----------|------|
| 1 | ida | | | | | | |
| 2 | ida | | | | | | |
| 3 | ida | | | | | | |
| 4 | rollback | | | | | | |

## Cleanup

| Item | Estado |
|------|--------|
| Allowlist WRITE removida | |
| Sessão API revogada | |
| Tags iptables exclusivas F2 = 0 | |
| `DEVICE_INSTALLATION_ALLOWLIST` / runtime limpos | |
| Health API pós-recreate | |

## Distinções preservadas

- Controller CML ≠ nó IOS-XE.
- SC-CML-IOSXE-W ≠ SC-CML-IOSXE-R ≠ SC-134 RouterOS.
- **`lab_rbac` não se aplica.**

## Proibido neste arquivo

Senhas, tokens, PEM, JWT, `.env`, dump de config, IP de bancada, fingerprint TLS/SSH completo.
