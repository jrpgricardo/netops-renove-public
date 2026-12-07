# Evidência — F2 VLAN candidato L2 CML (`SC-CML-IOSXE-W`) — retomada 2026-09-23

**Gate:** `SC-CML-IOSXE-W` (≠ SC-CML-IOSXE-R · ≠ SC-134)  
**Ciclo:** T1388/T1389 retomada pós-`PATH_AWX_TO_CML_READY`  
**Resultado:** **`F2_ABORTED`** · `resultado=aborted`  
**Política:** Autonomia de Laboratório · **sem** push · **sem** alteração de infra/Day-0/bridge85  
**Precedente:** `f2-cml-iosxe-l2-vlan-20260923.md` (aborto por path L3; tip `b6720e6`)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-23T03:00Z |
| tip_inicial | `b6720e6` |
| tip_final | `1faae20` |
| gate_id | `SC-CML-IOSXE-W` |
| device_name | `iosxe-l2-cand-lab` |
| feature_tag | `cml_iosxe_vlan_l2_capable` |
| credential_alias_ro / write | `cml-iosxe-lab-ro` / `cml-iosxe-lab-write` |
| lab_class / sod_policy | `lab_cml_iosxe_vlan` / `strict` |
| vlan_id_lab | **3101** · nome `f2lab3101` |
| playbook_ida (pré-fix) | hash `7780ef87…` |
| playbook_ida (pós-fix, não lançado) | hash `d387e852…` (`ssh -tt` multilinha) |
| playbook_rollback (pós-fix) | hash `1ee9a4bf…` |
| sessao_f2_id | `14ff769f-…` (**revogada**) |
| plan_id | `af95cc88-…` |
| execution_id | `ad3250d8-…` · `awx_job_id=2` · `falhou` · `pos_checagem_falhou` |
| infra_path | **PATH_AWX_TO_CML_READY** (Host Cursor) |
| iosxe-ro | **intocado** |

## Declaração de VMs

```text
Autorizadas: .82 · .81 · .85 (candidato)
Proibidas: produção · Internet · Forti/RouterOS mutate · alterar NIC/IP/bridge85/Proxmox
```

## Pré-check (obrigatório TCP/22)

| Item | Resultado |
|------|-----------|
| Tag capable + RO primary + sessão F2=0 + tags W=0 | **pass** |
| VLAN 3101 ausente (RO) | **pass** |
| Catálogo/hashes alinhados (pré-fix) | **pass** |
| iosxe-ro unsupported/intocado | **pass** |
| **TCP/22 `.81` host → candidato** | **PASS** |
| **TCP/22 container AWX → candidato** | **PASS** |
| TCP/22 revalidado pré-launch | **PASS** |

## Execução (única ida — sem retry)

| Etapa | Resultado |
|-------|-----------|
| Sessão F2 + janela + plano SoD strict | OK |
| Binding WRITE | OK |
| Allowlist W + T1282 | OK (4 + tags awx) |
| Launch AWX job `2` | **failed** (`pos_checagem_falhou`) |
| Mutação VLAN 3101 | **não** (RO: ABSENT após job) |
| Rollback humano | **skip** (sem mutação) |
| Restore RO + revogar sessão | OK |
| Cleanup allowlist/T1282/DEVICE allowlist | tags **0** · app allowlist empty |

## Causa raiz

Path L3 `.81`→candidato **OK** (NIC dedicada). A ida falhou porque o playbook HW usava SSH remoto **one-liner com `;`**, que neste `ioll2-xe` **não** aplica `configure terminal` / `vlan`. Prova offline (sem AWX): `ssh -tt` + stdin multilinha cria/remove VLAN 3101 com sucesso; one-liner não.

**Sem segunda ida** neste ciclo (regra: uma ida; não repetir automaticamente).

## Correção versionada (sem re-launch)

Playbooks atualizados para `ssh -tt` multilinha + pós-check por string `not found in current VLAN database` (rc SSH≠sinal de ausência neste nó). Hashes:

- ida `d387e85288db8c1540956ef98e709a06b1dd1fc713e15523e97528f5c0ca90c1`
- rollback `1ee9a4bfdee229b126cd0c1a525cd19acf643897b1a0f0fa7bd7c7d8ffc1da57`

Catálogo DB + `CONTENT_HASHES.md` atualizados. Retomar T1389 com estes hashes.

## Binding

| Momento | primary |
|---------|---------|
| antes | RO |
| durante | WRITE |
| depois | RO |

## Decisão

**`F2_ABORTED`** — path OK · launch único falhou sem mutação · cleanup OK · playbook corrigido para próxima sessão.

## Confirmações

- [x] Sem push  
- [x] Sem segredo no git  
- [x] Sem alteração de infraestrutura nesta sessão agente  
- [x] iosxe-ro / Forti / RouterOS / produção intocados  
