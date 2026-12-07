# C3 — Observabilidade sessões WRITE (negativos) — 2026-09-25

| Campo | Valor |
|-------|-------|
| fatia | allowlist/redact/correlação SC-134 · F2 CML · F2 Forti |
| teste | `apps/web/tests/unit/observability-write-session-audit-negatives.spec.ts` |
| resultado | **17 PASS** |
| segredos | nenhum versionado — só literais efêmeros no teste |

## Garantias

- Ações `*.write_session.created|revoked` não listam `justification` nem campos de valor.
- `redact` omite poluição (password/token/PEM/Bearer) e mantém só allowlist.
- Logger não ecoa segredo mesmo com `correlationId`.

## EXTERNAL

Inalterado (RO/SoD/janela/T1422/GO live).
