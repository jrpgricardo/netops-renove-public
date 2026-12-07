# 0049 — binding WRITE temporário CML (offline)

**Incremento:** `specs/0049-cml-write-binding-state-machine/`  
**Host de código:** `lab-a`

## Contradição

O pré-check HW só seguia se `credential.alias` já era `cml-iosxe-lab-write`. O trap `bindWrite` recusa o device que já está nesse alias. Ligar os dois sem redesenho fechava o único caminho.

## Decisão

Repouso é RO. O pré-check não grava o ponteiro: RO passa a checagem estrutural; WRITE sem o flag da janela vira `cml_write_persistente_proibido`. Execute e rollback HW chamam `withF2CmlIosxeWriteBindingAutorizado`, que só então troca para WRITE e restaura RO. A migration 0055 guarda o estado na sessão e impede duas sessões ativas no mesmo device.

## Gates

| Gate | Resultado |
|---|---|
| typecheck | PASS |
| lint | PASS |
| unit | 118 files, 1157 testes PASS |
| contract | 339 testes PASS |
| trace | PASS |
| gitleaks staged | sem vazamento |

## Coverage `.80`

| Campo | Valor |
|---|---|
| Tip | `6dd4523` |
| Log | `/tmp/netops-coverage-cml-bind-20260928.log` |
| Veredito | PASS (`EXIT:0`) |
| Test Files | 244 passed, 2 skipped |
| Tests | 2464 passed, 33 skipped |
| Stmts global | 81.46% |
| `lib/automacao` | 90.03% |

E2E/axe não rodou: não houve mudança de componente ou rota de browser. As mensagens novas ficam no mapa já consumido pela UI.

## EXTERNAL_DEFERRED

Inalterado. Sem I/O no controller CML, sem Forti, sem push. T1407 segue aberta.

