# Checklist — Requirements (0046 CML / IOS-XE leitura)

**Data**: 2026-09-20 · **Spec**: 1.0 · **Gate**: SC-CML-R

| # | Requisito | Artefato | OK? |
|---|-----------|----------|-----|
| 1 | US com aceite | spec.md | ☑ |
| 2 | In/out scope explícito | spec.md | ☑ |
| 3 | SC mensuráveis (SC-CML-R-*) | spec.md | ☑ |
| 4 | Distinção controller ≠ nó ≠ Forti | spec + PRODUCT-BRIEF | ☑ |
| 5 | Matriz sem permissões novas / sem `?` | contracts/permission-matrix.md | ☑ |
| 6 | Delta API (sem rotas novas) | contracts/api-devices-inc2-cml-delta.md | ☑ |
| 7 | Tasks T13xx W0–W3 | tasks.md | ☑ |
| 8 | Plan fases + paralelismo/serialização | plan.md | ☑ |
| 9 | Runbook sessão RO | docs/runbooks/sc-cml-r-leitura.md | ☑ |
| 10 | Checklist operador SC-CML-R | checklists/sc-cml-r-leitura.md | ☑ |
| 11 | Pacote comum F1 referenciado | f1-lab-readiness-common | ☑ |
| 12 | Sessão RO não marcada como pass | evidence PENDING | ☑ |
| 13 | F2 / SC-119 / inventário inventado fora | spec/plan | ☑ |

W0 docs: requisitos de planejamento fechados. I/O lab só após alias + auth D-CML-02.
