# Evidência — F2 VLAN T1390 candidato L2 CML — 2026-09-23

**Gate:** `SC-CML-IOSXE-W`  
**Ciclo:** T1390 — playbooks pós-fix (`ssh -tt`)  
**Resultado:** **`F2_ABORTED`** · `resultado=aborted`  
**Motivo:** ida **PASS**; rollback AWX **falhou** (rc=2) embora RO final confirme VLAN **ausente** (compensação convergida no nó; sem retry).  
**Política:** Autonomia de Laboratório · sem push · sem alteração de infra

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-23T03:45Z |
| tip_inicial | `aca0796` |
| tip_final | `4062fac` |
| hashes_usados_ida | `d387e85288db8c1540956ef98e709a06b1dd1fc713e15523e97528f5c0ca90c1` |
| hashes_usados_rollback | `1ee9a4bfdee229b126cd0c1a525cd19acf643897b1a0f0fa7bd7c7d8ffc1da57` |
| awx_container_hash_confirmado | **sim** (rebuild antes do GO; ≠ 7780ef87 pré-fix) |
| device | `iosxe-l2-cand-lab` · tag `cml_iosxe_vlan_l2_capable` |
| vlan_id | **3101** · nome `f2lab3101` |
| sessao_f2 | `ef065fd7-…` → **revogada** |
| plan_ida | `eceefc7e-…` |
| exec_ida | `c56d0961-…` · job `1` · AWX **successful** · plataforma `sucesso` |
| plan_rollback | `087be85b-…` |
| exec_rollback | `bb7cca52-…` · job `2` · AWX **failed** · plataforma `falhou` |
| iosxe-ro | **intocado** |

## Pré-check (Agente A)

| Item | Resultado |
|------|-----------|
| Hashes disco / CONTENT_HASHES / DB / host `.81` | **PASS** (= pós-fix) |
| Container AWX (antes rebuild) | **FAIL** (ainda 7780ef87) → **rebuild** → **PASS** |
| One-liner `;` ausente | **PASS** |
| VLAN 3101 ausente (RO) | **PASS** |
| TCP/22 host `.81` | **PASS** |
| TCP/22 container AWX | **PASS** |
| TCP/22 pré-launch (host+ctr) | **PASS** |

## Execução

| Etapa | Resultado |
|-------|-----------|
| Sessão F2 + SoD strict + bind WRITE | OK |
| Allowlist W + T1282 | OK |
| Ida AWX job 1 | **successful** / `sucesso` |
| Pós-check RO ida | **PASS** — 3101 `f2lab3101` **active** |
| Rollback AWX job 2 (playbook rollback homologado) | **failed** rc=2 (1 launch; sem retry) |
| Pós-check RO final | **PASS** — 3101 **ABSENT** (`not found in current VLAN database`) |

## Cleanup

| Item | Resultado |
|------|-----------|
| Binding → RO | OK |
| Sessão F2 | revogada · ativas=0 |
| Tags W | **0** |
| Tags T1282 | **0** |
| DEVICE_INSTALLATION_ALLOWLIST | vazia |
| VLAN final | ausente |
| iosxe-ro | intocado |

## Decisão

**`F2_ABORTED`** — ciclo parcial: escrita F2 **comprovada** (ida+RO); compensação **convergida no nó** (RO ausente) mas job AWX de rollback **não** verde. Regra do pedido: rollback falhou → abortar sem retry.

**Residual (próximo ciclo, sem mutação agora):** endurecer `failed_when` do rollback para não falhar só por rc de `ssh -tt` quando pós-check já prova ausência (T1391).

## Confirmações

- [x] Sem push  
- [x] Sem segredo no git  
- [x] Sem alteração NIC/vmbr85/Day-0/Proxmox nesta sessão  
- [x] Sem Forti/RouterOS/produção  
- [x] Uma ida · um rollback · zero retries  
