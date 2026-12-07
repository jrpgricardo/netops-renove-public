# Release — F2 CML IOS-XE VLAN L2 (fechamento) — 2026-09-24

**Gate:** `SC-CML-IOSXE-W`  
**Escopo:** `iosxe-l2-cand-lab` apenas  
**Resultado:** **F2 CML L2 concluída no laboratório** (sem nova VLAN neste ciclo)  
**Política:** Autonomia de Laboratório · sem push · sem mutação CML/Forti/RouterOS/produção

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-24T23:10Z |
| tip_inicial | `72e87a1` |
| tip_final | `7546af2` |
| hashes_ida | `f5473f4b0d24ac8cdc26740308a997c39babb0652514c98813d9b4cfbc071db3` |
| hashes_rollback | `7d9354d569a62585cdf873e5b219b3a46389a3c98302bdb68678bb75cdf4ea24` |
| T1392 | **aplicado** (`name` → `vlan_name`) |
| sshpass | **Dockerfile** (`apt-get … sshpass`) · rebuild `--no-cache` `.81` · `/usr/bin/sshpass` |
| iosxe-ro | **intocado** · `cml_iosxe_vlan_l2_unsupported` |
| Forti F2 | **não iniciada** |

## Consolidação factual T1388–T1391

| Task | Resultado | Evidência |
|------|-----------|-----------|
| T1388 | PATH_AWX_TO_CML_READY | path L3 `.81`→candidato |
| T1389 | superseded por T1390 | — |
| T1390 | F2_ABORTED (ida PASS; rollback AWX rc=2) | `f2-cml-iosxe-l2-vlan-t1390-20260923.md` |
| T1391 | **F2_PASS** (ida+rollback AWX rc=0; RO present→absent) | `f2-cml-iosxe-l2-vlan-t1391-20260923.md` |
| T1392 | warning Ansible eliminado via `vlan_name` | este release |
| T1393 | release + gates fechamento | este release |

## T1392 — mudança (sem I/O no candidato)

- Precheck/intent: parâmetro canônico `vlan_name`; `name` legado aceito só na entrada e normalizado.
- `sanitizeCmlIosXeExtraVars` em execute/rollback: remove `name` dos extra_vars AWX.
- Playbook ida: `vlan_label: "{{ vlan_name | default('') }}"` — sem `vars['name']`.
- Rollback playbook: hash inalterado (não usava `name`).
- Catálogo DB + CONTENT_HASHES + pin de testes atualizados.

## AWX reprodutível

| Item | Resultado |
|------|-----------|
| `Dockerfile` linha `apt-get … openssh-client sshpass` | presente |
| Build `--no-cache` em `.81` | PASS (ciclo anterior deste fechamento) |
| `which sshpass` no container | `/usr/bin/sshpass` |
| Hash playbook ida no container AWX `.81` | = disco `f5473f4b…` / rb `7d9354d5…` |
| Job F2 / VLAN neste ciclo | **nenhum** |

## Gates (fechamento)

| Gate | Onde | Resultado |
|------|------|-----------|
| typecheck | `.82` | PASS |
| lint | `.82` | PASS |
| unit | `.82` | 844 passed |
| contract | `.82` | 322 passed |
| trace:check | `.82` | PASS |
| hash_playbooks.sh --check | `.82` | 10 OK (ida `f5473f4b…`) |
| worker gates.sh | `.82` | PASS · cov ~93.7% · piso connectors/devices OK |
| gitleaks (fatia/staged) | `.82` | no leaks; `secrets/lab-ro/*.jwt` gitignored (não versionados) |
| coverage:gate | `.80` | PASS · 2122 passed · All files ~79.9% |
| Playwright+axe `f1-readiness.spec.ts` | `.81` worktree `f1-e2e` | **3 passed** (~21s) · BUILD_ID `mqRhyoteGehsu7Reo_CDB` |
| speckit.converge (0046) | — | **converged** (sem append); T1374/T1375/T1377 IOL supersedidos pelo caminho L2 |

## Estado operacional (Agente D)

| Item | Resultado |
|------|-----------|
| Sessões F2 ativas / unrevoked | **0** |
| Sessões SC-134 unrevoked | **0** |
| Device `iosxe-l2-cand-lab` primary | alias `cml-iosxe-lab-ro` (ativa) |
| Device `iosxe-ro-lab` primary | alias `cml-iosxe-lab-ro` (ativa) |
| Devices com credential WRITE | **0** |
| Alias `cml-iosxe-lab-write` | existe (ativa) · **sem** device vinculado |
| Tags W / T1282 / cbx/callback | **0** |
| Binding inventário `lab_cml_iosxe_vlan` ativo | 2 (cand + iosxe-ro → `lab-cml-iosxe-hw`) — inventário lab, não WRITE |
| DEVICE_INSTALLATION_ALLOWLIST | vazia (`LEN=0`) |
| WRITE persistente em device | **não** |
| Segredo em Git | **não** |

## Segurança

| Severidade | Achados |
|------------|---------|
| Bloqueador / alto | nenhum |
| Médio | nenhum neste fechamento |
| Baixo | (1) `name` legado ainda aceito na entrada do precheck (só normaliza; não vaza para AWX). (2) Alias cofre `cml-iosxe-lab-write` ativa sem vínculo a device — residual de T1373; revogação opcional em ciclo futuro. |

## Declaração

**F2 CML L2 concluída** para `iosxe-l2-cand-lab` sob `SC-CML-IOSXE-W`.  
`iosxe-ro-lab` permanece **F2_UNSUPPORTED_ON_IOL**. Forti F2 fora de escopo.

## Confirmações

- [x] Sem push  
- [x] Sem nova VLAN / sessão F2 / binding WRITE / allowlist live / AWX mutador  
- [x] Sem alteração NIC/vmbr85/Day-0/Proxmox  
- [x] Sem Forti/RouterOS/produção  
- [x] Sem segredo em evidência  
