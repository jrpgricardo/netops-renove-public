# 0048 — certificação offline F2 Forti Address Object

**Data:** 2026-09-28  
**Host:** `lab-a`  
**Base:** `b1246d1`  
**Incremento:** `specs/0048-fortios-offline-certification/`

## O que o código passou a recusar

HTTP 200 sem corpo JSON deixava de ser mutação aplicada. O classificador devolve `malformed` / `corpo_malformado`.

`F2_PASS` só sai de `certificarCicloOfflineF2Fortios` quando a fonte é `simulador`, o nome começa com `netops-lab-`, a correlação é válida, a sessão simulada não expirou, o create e o pós-check presente convergem, o pós-check de rollback é 404 e o cleanup está zerado. DELETE HTTP 500 com GET 404 permanece `F2_PASS` e registra `delete_http_erro_pos_condicao_ausente`.

## Cenários de simulador novos

| Modo | Efeito |
|---|---|
| `malformed` | HTTP 200 corpo `<<<not-json`, store intacto |
| `disconnect` | socket cortado no POST, store intacto |
| `delete_error_absent` | DELETE 500 e GET seguinte 404 |

Modos já existentes (objeto existente, ausente, ownership, 401/403, timeout, fail, partial, drift, policy, tls_hi) não foram reescritos.

## Gates locais

| Gate | Resultado |
|---|---|
| `tsc --noEmit` | PASS |
| eslint da fatia | PASS |
| vitest `f2-fortios-offline-cert` + `f2-fortios-address-convergence` | 20 passed |
| pytest address (3 novos) | 3 passed |
| pytest address (arquivo, antes do ajuste do teste malformed) | 25 passed, 1 failed no teste novo; reteste dos 3 novos PASS |

## Fora deste incremento

UI não mudou neste incremento. E2E/axe na `.81` não se aplica.

## Coverage `.80`

| Campo | Valor |
|---|---|
| Tip | `d5375bf` |
| Worktree | `/opt/netops/worktrees/f1-coverage` |
| Log | `/tmp/netops-coverage-0048-20260928.log` |
| Veredito | PASS (`EXIT:0`) |
| Test Files | 242 passed, 2 skipped |
| Tests | 2429 passed, 33 skipped |
| Stmts global | 81.69% |
| `lib/automacao` | 91.87% |

Sync por git bundle, fast-forward, sem push. Sem paralelo com `.81`.

## Próximo NOW

Checkboxes abertos restantes são externos, backlog explícito ou números reservados: T1407, T742, T743, T750–T763, T781, T784, T634–T636, T193, T457–T470. Nenhum NOW independente de ação humana.

## EXTERNAL_DEFERRED

`PENDING_RO_CREDENTIAL_RESEED`, `PENDING_SOD_EXECUTOR`, janela live, `PRECHECK_HOST_IDENTITY_DRIFT`, T1407, B-037-E3, B-025, B-045c `DEFERRED_SCOPE`.

## Revisão da diff

Sem rota nova, sem leitura de cofre, sem token real, sem I/O na `.86`. Fonte diferente de `simulador` aborta a certificação.
