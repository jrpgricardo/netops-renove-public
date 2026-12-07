# Quality Checklist — Incremento 6 / AWX Real (laboratório)

**Status**: ✅ Aprovado — PM Ricardo, 2026-09-13 · **Data**: 2026-09-13 · **Versão**: 1.0

---

## Documentação (W0)

- [x] Artefatos 0044 v1.0
- [x] Matriz sem células `?`
- [x] ADRs 0033–0036 **✅ aprovados** (PM Ricardo, 2026-09-13)
- [x] D-6-01…12 respondidas — todas **A**, PM Ricardo, 2026-09-13
- [ ] Sync `packages/contracts/rbac-matrix.md` — pendente de execução (T1018 já autoriza)
- [x] Autorização implementação (T1018) — **2026-09-13**, PM Ricardo

---

## Constitution / segurança (PRs futuros W1–W4)

- [ ] Fail-closed no launch **real**
- [ ] Worker sem PG/OpenBao/AWX
- [ ] Segredo ausente de log/API/trilha/artifacts AWX
- [ ] Parcial ≠ sucesso com job vivo
- [ ] Isolamento A vs B (incluindo callback cruzado)
- [ ] Negativa auditada sobrevive
- [ ] `alvo_nao_laboratorio` + drift
- [ ] IA não dispara escrita
- [ ] RBAC ↔ contrato v3: nenhuma rota nova sem célula
- [ ] Sem IP/senha/token nos artefatos e fixtures

---

## Gates de código (após T1018)

Conforme `plan.md` / `CLAUDE.md`. Integração AWX + Compose lab: **somente VM** após
confirmação explícita. Firewall de lab: somente com autorização **nomeada** (D-6-08).

---

## Fora de escopo (verificar em PRs)

- [ ] Sem LLM real / tool-use livre
- [ ] Sem tickets/ITSM
- [ ] Sem W5/W6 Inc 4.1
- [ ] Sem escrita Nornir no worker
- [ ] Sem vendors/classes fora do piloto
- [ ] Sem equipamento de produção
- [ ] Sem Compose AWX no stack de produção
- [ ] Sem IPs/senhas/tokens nos artefatos
