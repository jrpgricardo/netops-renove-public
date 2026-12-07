# Campanha de qualidade — copy F1/F2 (2026-09-28)

**Host:** `lab-a`  
**Commit:** `73653e3`  
**Origem:** auditoria de UX sobre o painel de readiness.

## Correções

- Leitura RO concluída no painel F1 usa o rótulo e a ação de F1. A copy `session_done` / `F2_PASS` fica só no ciclo de escrita.
- Sem código de bloqueio e com desenvolvimento/simulador incompleto, o painel F2 não mostra o badge `GO_REAL_SESSION`.
- Enquanto o pré-voo carrega, o badge verde de GO não aparece.
- `EXECUTING` e `ROLLBACK_REQUIRED` têm rótulo e mensagem. Nenhum dos dois afirma ciclo concluído.

## Gates

| Gate | Resultado |
|---|---|
| vitest copy, readiness e contrato UX | PASS |
| eslint da fatia | PASS |
| `tsc --noEmit` | PASS |
| `gitleaks protect --staged` | sem vazamento |

## E2E/axe `.81`

| Campo | Valor |
|---|---|
| Worktree | `/opt/netops/worktrees/f1-e2e` |
| Tip | `73653e3` |
| BUILD_ID | `8LGp3-FCMpFU4YxdnRjGY` |
| Log | `/tmp/netops-e2e-ux-20260928.log` |
| Veredito | PASS (`EXIT:0`) |
| Tests | 31 passed, 11 skipped |

Coverage na `.80` não rodou de novo: esta fatia não altera API, automação, simulador nem contrato OpenAPI. Sem paralelo com `.80`.

## Ainda aberto, fora desta fatia

O OpenAPI de automação não lista vários `code` que as rotas já devolvem (`acesso_negado`, status de plano posteriores a `cancelado`, códigos de pré-check F2). Isso permanece diferença de contrato, sem mudança de comportamento nesta evidência.

## EXTERNAL_DEFERRED

`PENDING_RO_CREDENTIAL_RESEED`, `PENDING_SOD_EXECUTOR`, janela live, `PRECHECK_HOST_IDENTITY_DRIFT`, T1407, B-037-E3, B-025, B-045c `DEFERRED_SCOPE`.
