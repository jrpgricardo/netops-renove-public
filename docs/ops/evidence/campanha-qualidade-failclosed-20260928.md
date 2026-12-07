# Campanha de qualidade — fail-closed F2 (2026-09-28)

**Commit de código:** `d5cdd2b`  
**Host de coverage:** `netops-integration` (`.80`)  
**Worktree:** `/opt/netops/worktrees/f1-coverage`  
**Log:** `/tmp/netops-coverage-f2-20260928.log`

## Correções

- Certificação offline só aceita create `applied` ou `idempotent`. Kind `absent` aborta.
- Intenção CML que mistura criar e remover falha com `parametro_invalido_lab_cml_iosxe_vlan`.
- Pós-check CML com marcador de erro de CLI não é sucesso, mesmo se a frase de VLAN ausente aparecer.
- `ehGoRealSessionF2Fortios("PRECHECK_PASS")` é falso.
- Pedido de execução HW não pode enviar `correlation_id`, desligar `fortios_tls_validate`, usar `type` diferente de `ipmask`, nem um `ssh_known_host_entry` sem o pin do device.
- Bind Forti sem alias WRITE no execute vira 409 `f2_fortios_write_ausente` com `automation.execution.denied`.

## Não alterado

O trap WRITE do CML não entrou no `executePlan`. O pré-check só segue se o device já aponta para o alias WRITE, e o trap recusa esse estado com `device_ja_apontando_write`. Ligar o trap sem mudar o pré-check impediria o único caminho que hoje passa.

## Coverage

| Campo | Valor |
|---|---|
| Veredito | PASS (`EXIT:0`) |
| Test Files | 243 passed, 2 skipped |
| Tests | 2435 passed, 33 skipped |
| Stmts global | 81.78% |
| `lib/automacao` | 91.77% |

E2E na `.81` não rodou: esta fatia não altera UI. Sem paralelo com `.81`.

## EXTERNAL_DEFERRED

`PENDING_RO_CREDENTIAL_RESEED`, `PENDING_SOD_EXECUTOR`, janela live, `PRECHECK_HOST_IDENTITY_DRIFT`, T1407, B-037-E3, B-025, B-045c `DEFERRED_SCOPE`.
