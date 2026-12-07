# SC-FTG-W · pré-voo consolidado — 2026-09-25

**Gate:** `SC-FTG-W` · Address Object lab  
**Veredito:** **NO_GO_REAL_SESSION** / **não** `PRECHECK_PASS`  
**Sessão / allowlist / bind WRITE / AWX launch / mutação `.86`:** **não** iniciados  

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T11:45Z |
| HEAD_inicial_campanha | `6150ee8` |
| HEAD_final | `ff96edc` |
| tip_ahead | 255 (sem push) |
| now_utc | 2026-09-25T11:45Z |
| janela_formulário | 12:00–14:00Z |
| janela_aberta_agora | **não** |
| janela_expirada | **não** |
| object_name | `netops-lab-ao-f2-20260925` |
| object_type | `ipmask` |
| address_value | `203.0.113.50/32` |
| vdom | N/A |
| backup_ref | `lab-sc-ftg-w-ao-preflight-20260925` |

## Agentes

| Agente | Commit | Código |
|--------|--------|--------|
| A metadata RO/WRITE | `9652565` | **PENDING_RO_CREDENTIAL_RESEED** (cofre 404; PG metadata OK) |
| B SoD/janela | `c5d4d7d` | **PENDING_SOD_EXECUTOR** · **PENDING_WINDOW_NOT_OPEN** |
| C HW/AWX | `f3f4475` | **FAIL** `PLAYBOOK_HASH_DIVERGE` / **T1422** |
| D pré-check RO | — | **DEFERRED** (A/B/C não verdes) |
| E hardening testes | `8819909` | DONE (unit only; sem coverage/E2E) |
| F segurança | `ff96edc` | **NO_GO_REAL_SESSION** |

## TLS

REPIN_OK (evidência prévia) · pin prefix `340cd5e8…938e` · HI confirmada — **não** revalidada live neste pré-voo (D deferred).

## Cleanup / residual

| Check | Resultado (A/C) |
|-------|-----------------|
| Sessões F2 ativas | 0 |
| Devices WRITE | 0 |
| Primary | `fortigate-lab-ro` |
| Tags nft / allowlist | 0 (C) |

## Confirmações

- [x] Sem push · sem segredo em Git  
- [x] Sem kv get / secret-bridge  
- [x] Sem I/O Address Object / policy / NAT  
- [x] Params humanos inalterados  

**Próximo humano:** ver `f2-fortigate-sc-ftg-w-agent-f-20260925.md` § ações mínimas → repetir pré-voo → só então GO.
