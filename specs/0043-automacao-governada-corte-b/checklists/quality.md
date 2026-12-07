# Quality Checklist — Incremento 5 / Corte B

**Status**: Planejamento aprovado · **Data**: 2026-09-11 · **Versão**: 1.0

---

## Documentação (Fase 0)

- [x] Artefatos 0043 v1.0
- [x] Matriz sem células `?`
- [x] ADRs 0029–0032 **Aprovados**
- [x] D-5-B-01…10 respondidas
- [x] Sync `packages/contracts/rbac-matrix.md` — W5-CorteB / T925 (2026-09-11)
- [x] Autorização implementação (T918) — PM 2026-09-11
- [x] W5-CorteB T920–T927 concluídos (modelo/RLS/contratos/testes); W6 T930–T936 com mock HTTP (sem Compose AWX); W7 T940–T948 e W8 T960–T973 concluídos com 100% de gates na VM e localmente.
- [x] T948 desta fatia B-028: 3/3 e smoke na `.81` em 2026-10-15, commit testado `bdf4473`. Repetir com `sh tests/e2e/run-t948.sh` a partir de `apps/web`.

---

## Constitution / segurança (PRs futuros W5–W8-CorteB)

- [x] Fail-closed no disparo AWX
- [x] Worker sem PG/OpenBao
- [x] Segredo ausente de log/API/trilha
- [x] Parcial ≠ sucesso
- [x] Isolamento A vs B
- [x] Negativa auditada sobrevive
- [x] Allowlist + limites piloto
- [x] IA não dispara escrita
- [x] RBAC ↔ contrato: nenhuma rota v2 sem célula

---

## Gates de código (após T918)

Conforme `plan.md` / CLAUDE.md. Integração AWX: **somente VM** após confirmação.

---

## Fora de escopo (verificar em PRs)

- [x] Sem LLM real / tool-use livre
- [x] Sem tickets/ITSM
- [x] Sem W5/W6 Inc 4.1
- [x] Sem escrita Nornir no worker
- [x] Sem vendors/classes fora do piloto
- [x] Sem IPs/senhas/tokens nos artefatos
