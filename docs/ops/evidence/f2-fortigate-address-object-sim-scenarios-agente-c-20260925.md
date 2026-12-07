# F2 FortiGate · Address Object — cenários simulador/contratos (Agente C · 2026-09-25)

**SIMULATION ONLY** — sem sessão live · **sem** I/O mutador `.86` · **sem** push.

| Campo | Valor |
|-------|--------|
| tip_base | ~3310917 |
| escopo | expandir cenários simulador address + unit/contract |
| contrato mutador policy/NAT/rota/intf/user/cert/VDOM | **não** expandido |

## Cenários cobertos

| Cenário | Artefato |
|---------|----------|
| create idempotente | pytest + `classificarMutacaoAddressF2Fortios` |
| conflito nome | pytest `address_ownership_conflict` |
| ownership incorreto | pytest 403 ownership_* |
| objeto vinculado policy | pytest `address_vinculado_a_policy` (refs no store) |
| rollback objeto ausente | pytest DELETE → `absent` |
| timeout | modo `timeout` POST/DELETE/GET |
| 401/403 | pytest auth + modo `forbidden` |
| TLS/HI bloqueada | modo `tls_hi` + live `PRECHECK_HOST_IDENTITY_DRIFT` |
| VDOM N/A | pytest + `assertVdomNaF2Fortios` |
| cleanup após erro | store vazio pós-fail + `CLEANUP_INCOMPLETE` residual |

## Confirmações

- [x] Sem `.86` / allowlist live / segredo
- [x] Sem expandir OpenAPI para policy/NAT/rota/intf/user/cert/VDOM mutador
- [x] Sem push
