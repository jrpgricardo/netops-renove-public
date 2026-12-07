# Agente D — UX/a11y/observabilidade SC-FTG-W (2026-09-25)

**Veredito:** copy/estados SC-FTG-W cobertos · **sem** UI de bypass · **sem** `.86` · **sem** push  
**Tip base:** `3310917` · commit local após gates desta fatia

## Escopo

| Item | Resultado |
|------|-----------|
| Copy PREPARED / PENDING_* / PLAYBOOK_HASH_DIVERGE / PRECHECK_PASS / NO_GO / F2_PASS / F2_ABORTED | DONE — `lab-readiness-campaign-copy` + `erros-ui` + painel |
| Mensagens factuais sem segredo/FP completo | DONE — sanitização + testes |
| A11y (contraste, semântica, loading, alerta) | DONE — painel F2 (bg neutro, text-100/200, role/aria) |
| Audit allowlist cadeia precheck/sessão/bind/AWX/rollback | DONE — negativos em `observability-write-session-audit-negatives` |
| Cleanup audit dedicado | GAP documentado — residual via snapshot puro + revoke/restore; ação inventada falha fechada |
| UI bypass de gates | AUSENTE (`data-f2-fortios-gate-locked`) |
| E2E `.81` | **não** iniciado — UI material de copy/a11y coberta por unit/contract; Integrator decide Playwright |

## Gates (fatia)

Ver relatório final do agente (typecheck · lint fatia · unit · contract · gitleaks).

## Confirmações

- Sem mutação appliance `.86`
- Sem segredo / FP completo / `.env` em Git ou evidência
- Sem merge/push
