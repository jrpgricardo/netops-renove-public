# Tasks: Incremento 5 — Automação Governada por IA — Corte B

**Status**: Planejamento aprovado · **Data**: 2026-09-11 · **Versão**: 1.0  
**Spec**: `specs/0043-automacao-governada-corte-b/spec.md`

Legenda: `[P]` Planejamento · `[I]` Implementação · `[E]` Execução AWX · `[V]` Validação  
Pacotes: **W5–W8-CorteB** (≠ W5/W6 Inc 4.1).

**Código / AWX / Compose**: não iniciar até o PM autorizar W5-CorteB explicitamente.

---

## Fase 0 — Planejamento / aprovação PM

- [x] T900 [P] Criar árvore `specs/0043-automacao-governada-corte-b/`
- [x] T901 [P] `spec.md` — FR/SR/SC + D-5-B
- [x] T902 [P] `plan.md` — W5–W8-CorteB
- [x] T903 [P] `data-model.md`
- [x] T904 [P] `quickstart.md`
- [x] T905 [P] `tasks.md`
- [x] T906 [P] `contracts/api-automacao-governada-v2.yaml`
- [x] T907 [P] `contracts/permission-matrix.md` — **sem células `?`** (v1.0)
- [x] T908 [P] `checklists/requirements.md`
- [x] T909 [P] `checklists/quality.md`
- [x] T910 [P] ADR-0029 — **Aprovado**
- [x] T911 [P] ADR-0030 — **Aprovado**
- [x] T912 [P] ADR-0031 — **Aprovado**
- [x] T913 [P] ADR-0032 — **Aprovado**
- [x] T914 [P] PM responde D-5-B-01…10 — **2026-09-11**
- [x] T915 [P] Atualizar contratos, matriz e data-model com D-5-B
- [x] T916 [P] ADRs 0029–0032 Status Aprovado
- [x] T917 [P] Relatório Fase 0 / plano final para aprovação de implementação
- [x] T918 [P] **PM autoriza início de W5-CorteB (código)** — 2026-09-11

---

## W5-CorteB — Modelo de dados e contratos *(após T918)*

- [x] T920 [I] Migrações catálogo, execução, janela, limites piloto (reversão documentada) — 0038/0039
- [x] T921 [I] RLS par org+ambiente em todas as tabelas novas
- [x] T922 [I] Extensão estados `automation_plan` pós-`aprovado` + constraints piloto vendor/classe
- [x] T923 [I] `audit_log.action_type` somente-adição (FR-100) + `redact.ts`
- [x] T924 [I] Tipos TS alinhados ao YAML v2 (`lib/automacao/types.ts`)
- [x] T925 [I] Sync `packages/contracts` + motor RBAC com matriz v1.0 (sem `?`)
- [x] T926 [V] Isolamento A vs B (id, lista, insert, constraints) — FR-101 · VM 8/8 + rls 12/12
- [x] T927 [V] Contrato: OpenAPI v2 ↔ matriz 0043 ↔ publicada (sem rotas App Router ainda)

---

## W6-CorteB — AWX + fronteira worker *(ADR-0029, 0030, 0032)*

**Autorização PM 2026-09-11**: W6 **somente com mock HTTP de AWX** (sem Compose AWX).

- [x] T930 [I] Cliente AWX somente na web; job template = playbook catalogado — mock HTTP
- [x] T931 [I] Secret-bridge de launch (OpenBao); valor só em memória (D-5-B-10 **A**)
- [x] T932 [I] Callback mTLS + claim; ignorar `org_id` no corpo (D-5-B-09 **A**)
- [x] T933 [I] Worker: zero PG, zero OpenBao, zero rota `automation_*`
- [x] T934 [V] Teste de fronteira worker — `test_no_automation_awx.py`
- [x] T935 [V] AWX indisponível → sem job órfão; plano permanece `aprovado`
- [x] T936 [V] Varredura: zero segredo em log/trilha/extra_vars

---

## W7-CorteB — Executar, janela, pré/pós *(D-5-B-01, 02, 03, 07)*

- [x] T940 [I] `POST .../executar` — só gestor/admin; segregação solicitante
- [x] T941 [I] Janela: 409 `fora_da_janela`; exceção rollback automático pós-falha
- [x] T942 [I] Pré-check: playbook + allowlist + backup recente
- [x] T943 [I] Pós-check + estados parciais
- [x] T944 [I] Cancelar execução (gestor/admin)
- [x] T945 [I] UI execução (sem AWX na UI; status + ações)
- [x] T946 [V] Segregação 403 auditado que sobrevive — integração VM (`automacao-execute-isolation` 4/4)
- [x] T947 [I] B-027: omitir `intent_text` nas respostas para `leitor`
- [x] T948 [V] B-028 (pacote UX): E2E reprovar/cancelar + banner conflito — E2E VM 7/7 (2026-09-11); reexecução isolada na `.81` em 2026-10-15, commit `bdf4473`, 3/3 em 20,6 s, smoke na mesma execução. Repetir: `sh tests/e2e/run-t948.sh` a partir de `apps/web`

---

## W8-CorteB — Rollback, limites, gates *(D-5-B-04, 06, 08)*

- [x] T960 [I] Rollback conforme `rollback_mode` do playbook
- [x] T961 [I] Limites piloto: apenas as duas linhas vendor/classe
- [x] T962 [I] Timeout 30 min; retenção evidência 90 dias (política)
- [x] T970 [V] Gates locais: typecheck, lint, unit, contract, trace, coverage, gitleaks
- [x] T971 [V] Worker `gates.sh`
- [x] T972 [V] Integração — **VM Linux** após confirmação explícita
- [x] T973 [V] E2E execução (VM) + relatório sanitizado

---

## Fora desta sprint / bloqueados

- W5/W6 **Inc 4.1** (B-017): até T781 + autorização PM distinta
- LLM real, tickets, vendors/classes além do piloto
- Merge/push sem autorização
