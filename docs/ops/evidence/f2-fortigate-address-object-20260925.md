# F2 FortiGate Address Object — campanha SC-FTG-W (2026-09-25)

**Status sessão:** **não executada** (`NO_GO_REAL_SESSION`)  
**HEAD:** `ff96edc` · ahead origin · **sem push**

## Params aprovados (inalterados)

| Campo | Valor |
|-------|--------|
| object_name | netops-lab-ao-f2-20260925 |
| object_type | ipmask |
| address_value | 203.0.113.50/32 |
| vdom | N/A |
| backup_ref | lab-sc-ftg-w-ao-preflight-20260925 |
| fluxo pretendido | create → RO present → rollback delete → RO absent |

## Resultado live

| Etapa | Estado |
|-------|--------|
| Sessão SC-FTG-W | **não criada** |
| Allowlist | **não aplicada** |
| Bind WRITE | **não** |
| Ida AWX | **não** |
| Pós-check present | **não** |
| Rollback AWX | **não** |
| Pós-check absent | **não** |
| Veredito | **não** `F2_PASS` · **não** `F2_ABORTED` (sessão nunca aberta) |

## Bloqueadores factuais

1. `PENDING_RO_CREDENTIAL_RESEED`  
2. `PENDING_SOD_EXECUTOR`  
3. `PENDING_WINDOW_NOT_OPEN` (no instante do pré-voo 11:45Z)  
4. `T1422` / `PLAYBOOK_HASH_DIVERGE`  

Evidências A–F: `f2-fortigate-sc-ftg-w-agent-{a,b,c,f}-20260925.md` · E testes `8819909`.
