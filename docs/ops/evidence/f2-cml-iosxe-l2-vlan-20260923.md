# Evidência — F2 VLAN candidato L2 CML (`SC-CML-IOSXE-W`) — 2026-09-23

**Gate:** `SC-CML-IOSXE-W` (≠ SC-CML-IOSXE-R · ≠ SC-134)  
**Ciclo:** T1377 / T1387 preparação + 1ª ida controlada  
**Resultado:** **`F2_ABORTED`** · `resultado=aborted`  
**Política:** Autonomia de Laboratório · **sem** push · **sem** alteração Day-0 / bridge85 / Proxmox

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-23T02:32Z |
| tip_inicial | `5afbca9` |
| tip_final | `2b28396` |
| gate_id | `SC-CML-IOSXE-W` |
| device_name | `iosxe-l2-cand-lab` |
| device_id | `12942c3c-dd38-4e3f-b1db-d55a34cdb86b` |
| feature_tag | `cml_iosxe_vlan_l2_capable` |
| credential_alias_ro | `cml-iosxe-lab-ro` |
| credential_alias_write | `cml-iosxe-lab-write` |
| lab_class | `lab_cml_iosxe_vlan` |
| sod_policy | `strict` |
| vlan_id_lab | **3101** (faixa 3100–3110) · nome lógico `f2lab3101` |
| playbook_ida_slug | `lab-cml-iosxe-vlan` |
| playbook_rollback_slug | `lab-cml-iosxe-vlan-rollback` |
| content_hash_ida | `7780ef8761892c9338852eb6fd155d6e64e37b02a94ceacad1b3d57264adc8e9` |
| content_hash_rollback | `3125c9c41db09357d69900e11fb3d01b024cf05b0c98ad0b0e2d14edca538077` |
| sessao_f2_id | `80dec691-…` (revogada) |
| plan_id | `c3083da4-…` |
| execution_id | `4886088f-…` · `awx_job_id=1` · status plataforma `falhou` |
| backup_db | `offline:lab-offline-stub-f2-l2-20260923` (metadados; dump **fora** do git) |
| sc_cml_l2_ro_ref | `docs/ops/evidence/cml-iosxe-l2-candidate-ro-20260923.md` |
| iosxe-ro / netops-iosxe-ro | **intocado** · primary `cml-iosxe-lab-ro` |
| Forti / RouterOS / produção | **não** |

## Declaração de VMs

```text
Autorizadas: .82 (web/cofre/pré-pós) · .81 (AWX Lab) · .85 (topologia CML lab)
Proibidas: produção · Internet · cliente · System Bridge mgmt · Forti/RouterOS mutate
Host/infra Proxmox / Day-0 / bridge85 / IP gestão: não alterados neste ciclo
```

## Pré-condições (gates técnicos)

| Item | Resultado | Nota sanitizada |
|------|-----------|-----------------|
| Alias WRITE separado | **pass** | vault reseeds metadata OK · sem valor em evidência |
| Device inicia RO → bind WRITE sessão | **pass** | binding WRITE só na janela F2 |
| Catálogo / hashes homologados | **pass** | slugs HW + hashes disco alinhados |
| Feature capable no candidato | **pass** | tag `cml_iosxe_vlan_l2_capable` |
| iosxe-ro bloqueado (IOL) | **pass** | permanece unsupported / intocado |
| Sessão F2 server-side ≠ SC-134 | **pass** | criada após prep; janela curta |
| SoD strict (aprovador ≠ solicitante) | **pass** | plano `aprovado` |
| Backup evidence DB | **pass** | linha `automation_device_backup_evidence` |
| Precheck RO VLAN 3101 ausente | **pass** | CLI L2 reconhecida (ciclo RO) |
| Allowlist W `.81` TCP/22 /32 | **pass** | apply + trap; 4 tags → cleanup 0 |
| T1282 AWX API `.82`↔`.81` | **pass** | apply; ping API 401 (auth) |
| AWX Lab saudável | **pass** | API up; job aceito |
| **Conectividade L3 `.81` → candidato :22** | **fail** | timeout SSH; `.81` **sem** NIC/rota na L2 mgmt dedicada (só `.82` tem path) |
| Segurança alto/bloqueador | **n/a** | abort por path L3 |

## Execução

| Etapa | Resultado |
|-------|-----------|
| 1 Allowlist W apply | OK |
| 2 Sessão F2 ativa | OK |
| 3 Binding WRITE | OK |
| 4 Launch ida AWX (job `1`) | **aceito** HTTP 202 → job **failed** (SSH timeout) |
| 5 Pós-check RO VLAN 3101 | **ABSENT** (ida **não** aplicada) |
| 6 Rollback humano | **skip** (sem mutação) |
| 7 Pós-check pós-rollback | **skip** |
| 8 Restore RO | OK (`cml-iosxe-lab-ro`) |
| 9 Revogar sessão F2 | OK (`revogada`) |
| 10 Cleanup allowlist W + T1282 | OK · tags `netops-cml-iosxe-w:*` = **0** · `netops-sc134-awx:*` = **0** |
| `DEVICE_INSTALLATION_ALLOWLIST` | limpa · web recreate |

## Causa raiz (aborto)

O executor AWX na `.81` **não alcança** o host de gestão do candidato na L2 dedicada (`timeout` TCP/22).  
A `.82` alcança o mesmo destino. Allowlist iptables na `.81` estava correta (`/32:22`), mas **não substitui** path L3/NIC ausente na `.81`.

**Fora de escopo deste ciclo** (proibido pelo pedido): adicionar NIC/rota Proxmox na `.81`, alterar bridge85, Day-0 ou IP de gestão.

**Desbloqueio futuro (operador/infra, fora deste agente):** expor a L2 mgmt dedicada também à `.81` (NIC/rota `/32` ou path homologado) **sem** CIDR amplo — depois repetir F2 com novo GO.

## Binding (antes / durante / depois)

| Momento | `iosxe-l2-cand-lab` primary |
|---------|------------------------------|
| antes | `cml-iosxe-lab-write` (já na sessão) |
| durante launch | `cml-iosxe-lab-write` |
| depois cleanup | `cml-iosxe-lab-ro` |

| Device | Primary final |
|--------|---------------|
| `iosxe-ro-lab` | `cml-iosxe-lab-ro` (intocado) |

## Decisão final

**`F2_ABORTED`** — preparação e guards de plataforma verdes; 1ª ida lançada e **falhou sem mutação**; cleanup completo; VLAN lab **ausente**; sem rollback necessário.

Não é `F2_PASS`. Não é `F2_BLOCKED` pré-launch (launch ocorreu); o bloqueio L3 deveria ter sido gate de Agent C antes do GO — registrado como lacuna operacional.

## Confirmações

- [x] Sem push / sem merge remoto  
- [x] Sem segredo / `.env` / PEM / JWT / FP completo / IP sensível / dump no git  
- [x] Sem alteração Forti / RouterOS / produção  
- [x] Sem prune / `down -v` / reset destrutivo  
- [x] `iosxe-ro` intocado  

## Artefato de código neste ciclo

- Matching NL→params CML VLAN: `apps/web/lib/automacao/cml-iosxe-vlan-intent-match.ts` + uso em `pipeline.ts` (necessário para plano com params VLAN).
