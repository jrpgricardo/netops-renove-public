# F1 — fechamento técnico sessões RO CML/Forti (2026-09-21)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-21 |
| tip_base_sessoes | `5ad7314` |
| vm_netops | `lab-a` (.82) |
| push | **não** |

## Status dos gates

| Gate | Resultado | Evidência |
|------|-----------|-----------|
| **SC-CML-R** (controller) | **pass** · `validate_success` | `b038-f1-cml-20260921.md` |
| **SC-FTG-R** | **pass** · discovery **parcial** | `b038-f1-forti-20260921.md` |
| Nó IOS-XE (`cml-iosxe-lab-ro`) | **PENDING_AUTH** | checklist `docs/runbooks/sc-cml-r-iosxe-node-checklist.md` |
| F2 | **fora** | — |
| B-037-E3 | **PENDING_OFFLINE** | inalterado |

## Fechamento operacional

| Item | Estado |
|------|--------|
| Allowlist instalação | **vazia** |
| Regras/tags F1 temporárias | **0** |
| Cleanup pós-sessões | `f1-cleanup-pos-sessoes-20260921.md` |
| Rotação senha `admin@renove.test` | **PENDING_OPERATOR_TTY** — `f1-admin-password-rotation-20260921.md` |
| Revisão segurança (Agente 2) | 0 bloqueador/alto/médio |
| Gates tip (Agente 3) | typecheck/lint/unit/contract/worker/trace **pass**; gitleaks só em `secrets/` gitignored |

## Confirmações

- sem push;
- sem escrita CML / IOS-XE / FortiGate / RB5009;
- sem F2 / AWX HW / CIDR amplo / produção;
- fingerprints TLS confirmados sem TOFU;
- aliases RO preservados (`cml-controller-ro`, `fortigate-lab-ro`); WRITE F1 ausentes; RouterOS WRITE revogada.

## Próximo passo operador

1. TTY: `./db/maintenance/reset_user_password.sh`
2. Quando existir `cml-iosxe-lab-ro`: seguir checklist do nó IOS-XE (serializado, sem F2).
