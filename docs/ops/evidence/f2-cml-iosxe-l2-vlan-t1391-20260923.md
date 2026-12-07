# Evidência — F2 VLAN T1391 candidato L2 CML — 2026-09-23

**Gate:** `SC-CML-IOSXE-W`  
**Ciclo:** T1391 — sucesso do rollback por pós-condição + ciclo único ida/rollback  
**Resultado:** **`F2_PASS`** · `resultado=pass`  
**Política:** Autonomia de Laboratório · sem push · sem alteração de infra/Day-0/bridge85

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-23T04:40Z |
| tip_inicial | `204de04` |
| tip_final | `ab70100` (fix) · sessão HEAD `0767e47` |
| hashes_ida | `cd6a37d5e4020803a9eac431aa39fe8837813f466aea7f40bdfc61d45f28aab9` |
| hashes_rollback | `7d9354d569a62585cdf873e5b219b3a46389a3c98302bdb68678bb75cdf4ea24` |
| awx_container_hash_confirmado | **sim** (rebuild com Dockerfile + `sshpass`) |
| device | `iosxe-l2-cand-lab` · tag `cml_iosxe_vlan_l2_capable` |
| vlan_id | **3101** · nome `f2lab3101` |
| sessao_f2 | `877e8ad5-…` → **revogada** |
| plan_ida | `3f4a3484-…` |
| exec_ida | `569561da-…` · job `1` · AWX **successful** rc=0 · plataforma `sucesso` |
| plan_rollback | `9444492e-…` (humano catalogado, state=absent) |
| exec_rollback | `35f82e71-…` · job `2` · AWX **successful** rc=0 · plataforma `sucesso` |
| iosxe-ro | **intocado** |

## Causa T1390 (rc=2) e correção T1391

| Item | Fato |
|------|------|
| T1390 | Ida PASS; rollback removeu VLAN no nó; job AWX rollback **failed** por `remocao.rc != 0` (`ssh -tt` → rc=2) |
| Correção | Sucesso do rollback = pós-condição factual (`not found in current vlan database`) + ausência de erro transporte/CLI; **não** `failed_when: false` nem rc=2 automático |
| Classificador | `apps/web/lib/automacao/cml-iosxe-vlan-rollback-outcome.ts` + unit tests |
| Ida | `vars['name']` → `vlan_label` (evita colisão com atributo reservado `name` do play) |
| Imagem AWX | Rebuild sem Dockerfile deixou `sshpass` ausente → job ida inválido (`command not found`); corrigido com sync Dockerfile + `--no-cache` |

## Pré-check (GO)

| Item | Resultado |
|------|-----------|
| Hashes disco / CONTENT_HASHES / DB / container AWX | **PASS** (`cd6a37d5…` / `7d9354d5…`) |
| `sshpass` no container AWX | **PASS** (`/usr/bin/sshpass`) |
| VLAN 3101 ausente (RO) | **PASS** |
| TCP/22 host `.81` → candidato | **PASS** |
| TCP/22 container AWX → candidato | **PASS** |
| Device RO · F2 ativas=0 · tags W/T1282=0 (pré-janela) | **PASS** |
| iosxe-ro unsupported / intocado | **PASS** |

## Execução (uma ida · um rollback · zero retries)

| Etapa | Resultado |
|-------|-----------|
| Sessão F2 + SoD strict + bind WRITE | OK |
| Allowlist W + T1282 + callback cbx | OK |
| Ida AWX job 1 | **successful** rc=0 |
| Pós-check RO ida | **PASS** — 3101 `f2lab3101` presente |
| Rollback AWX job 2 (playbook rollback homologado) | **successful** rc=0 |
| Pós-check RO final | **PASS** — 3101 **ABSENT** |

## Cleanup

| Item | Resultado |
|------|-----------|
| Binding → RO | OK (`cml-iosxe-lab-ro`) |
| Sessão F2 | revogada · ativas=0 |
| Tags W | **0** |
| Tags T1282 (`.81`/`.82`) | **0** |
| Tags cbx | **0** |
| DEVICE_INSTALLATION_ALLOWLIST | vazia · web recreate |
| VLAN final | ausente |
| iosxe-ro | intocado |

## Segurança (Agente D)

| Severidade | Achados |
|------------|---------|
| Bloqueador / alto | nenhum no ciclo PASS |
| Médio | warning Ansible `reserved name: name` (extra_vars); mitigado com `vars['name']`/`vlan_label` |
| Baixo | ciclo inválido pré-sshpass abortado e limpo antes do ciclo PASS |

## Decisão

**`F2_PASS`** — ida e rollback AWX verdes; pós-checks RO present→absent; cleanup completo; sem bloqueador/alto.

## Confirmações

- [x] Sem push  
- [x] Sem segredo no git  
- [x] Sem alteração NIC/vmbr85/Day-0/Proxmox  
- [x] Sem Forti/RouterOS/produção  
- [x] Uma ida · um rollback · zero retries no ciclo declarado PASS  
