# Cadastro WRITE Forti · assistido UI — 2026-09-25

**Gate:** `SC-FTG-W` (prep)  
**Tarefa:** cadastro humano do alias `fortigate-lab-write` · **sem** sessão F2 · **sem** allowlist · **sem** AWX · **sem** I/O mutador Address Object  
**VM UI/cofre:** `lab-a` (loopback UI)

| Campo | Valor |
|-------|--------|
| data_utc_final | 2026-09-25T05:20Z |
| tip_referencia | `2cb945b`+ |
| resultado | **PASS_METADATA_READY** |
| alias_write | `fortigate-lab-write` |
| alias_ro | `fortigate-lab-ro` |
| escopo_funcional | Address Object somente |
| VDOM | **N/A** (confirmado operador / appliance sem VDOM) |

## 1. Auditoria (metadata-only · pós-cadastro)

| Check | Resultado |
|-------|-----------|
| `fortigate-lab-ro` | **ativa** · `api_token` · vault_version **2** · devices_bound=**1** · env **lab** |
| `fortigate-lab-write` | **ativa** · `api_token` · vault_version **1** · devices_bound=**0** · env **lab** |
| IDs RO ≠ WRITE | **sim** (registros distintos) |
| Sessões F2 Forti `status=ativa` | **0** |
| Devices com alias `%write%` | **0** |
| `DEVICE_INSTALLATION_ALLOWLIST` | vazia (`LEN=0`) |
| Tags temporárias (aprox.) | **0** |
| SC-134 unrevoked | **0** |

## 2. Escopo / VDOM / privilégio

| Item | Estado |
|------|--------|
| Escopo declarado | Address Object lab — leitura/criação/remoção do objeto de sessão |
| Proibido (não cadastrado neste escopo) | policy · NAT · rota · interface · VDOM admin · usuário · certificado · firmware · backup/global |
| Granularidade Forti | disponível (ciclo anterior: `fwgrp custom` address R/W; policy/service/schedule/others none) |
| `BLOCKED_EXCESSIVE_PRIVILEGE` | **não** |
| VDOM | **N/A** — não inventado |

## 3. Cadastro UI (fato)

| Campo | Valor |
|-------|--------|
| Apelido | `fortigate-lab-write` (exato) |
| Tipo | `api_token` |
| Ambiente | **lab** (mesmo org que RO) |
| Descrição sanitizada (evidência) | F2 Forti laboratório — Address Object somente |
| Campo descrição na UI | ausente no formulário atual — texto só nesta evidência |
| Vínculo persistente a device | **nenhum** |
| Valor do token | **não** lido (`kv get` / secret-bridge **não** usados) · **não** em chat/Git |

## 4. Encerramento

| Item | Valor |
|------|--------|
| F2 Forti ativas | 0 |
| Devices WRITE | 0 |
| `fortigate-lab-ro` | preservada |
| Allowlist | vazia |
| Tags temp | 0 |
| Sessão F2 / bind WRITE / allowlist / AWX | **não** neste ciclo de fechamento |
| I/O autenticado mutador `.86` (Address Object) | **não** |

## 5. Histórico curto (ciclos anteriores do mesmo dia)

| UTC | Resultado |
|-----|-----------|
| 03:20Z | BLOCKED — agente sem alcance UI loopback |
| 04:00Z–04:24Z | BLOCKED_SECURE_HANDOFF — UI/TTY operador |
| 04:42Z+ | cadastro humano concluído → metadata verde |
| 05:20Z | reauditoria confirma **PASS_METADATA_READY** |

## Confirmações

- [x] Sem push
- [x] Sem segredo em evidência/Git
- [x] Sem sessão F2 / bind / allowlist / AWX neste fechamento
- [x] Sem `bao kv get`
- [x] RO ≠ WRITE · WRITE sem device
