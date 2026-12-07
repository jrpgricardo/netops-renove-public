# Checklist — Requirements (0047 FortiOS leitura)

**Data**: 2026-09-20 · **Spec**: 1.0 · **Gate**: SC-FTG-R

| # | Requisito | Artefato | OK? |
|---|-----------|----------|-----|
| 1 | US com aceite | spec.md | ☑ |
| 2 | In/out scope explícito | spec.md | ☑ |
| 3 | SC mensuráveis (SC-FTG-R-*) | spec.md | ☑ |
| 4 | Appliance ≠ CML controller ≠ IOS-XE | spec + PRODUCT-BRIEF | ☑ |
| 5 | Matriz sem permissões novas | contracts/permission-matrix.md | ☑ |
| 6 | Delta API (sem rotas novas) | contracts/api-devices-inc2-forti-delta.md | ☑ |
| 7 | Tasks T13xx W0–W3 | tasks.md | ☑ |
| 8 | Plan fases + paralelismo/serialização | plan.md | ☑ |
| 9 | Runbook sessão RO | docs/runbooks/sc-ftg-r-leitura.md | ☑ |
| 10 | Checklist operador SC-FTG-R | checklists/sc-ftg-r-leitura.md | ☑ |
| 11 | Pacote comum F1 referenciado | f1-lab-readiness-common | ☑ |
| 12 | Sessão RO não marcada como pass | evidence PENDING | ☑ |
| 13 | F2 / VDOM inventado / SSH ubuntu fora | spec/plan | ☑ |

W0 docs fechados. I/O lab só após alias + auth D-F-02.
