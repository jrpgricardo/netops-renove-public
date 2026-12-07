# Convergence Findings — Incremento 2

**Data**: 2026-08-31  
**Feature**: `specs/002-cadastro-validacao-dispositivos/`  
**Prerequisites**: `check-prerequisites.sh --json --require-tasks --include-tasks` OK  
**FEATURE_DIR**: `/opt/netops/app/specs/002-cadastro-validacao-dispositivos`  
**Extensions**: nenhum (`.specify/extensions.yml` ausente)  
**tasks.md**: NÃO alterado (relatório apenas)

## Convergence Findings

| ID | Gap Type | Severity | Source | Evidence | Remaining Work |
|----|----------|----------|--------|----------|----------------|
| F1 | missing | MEDIUM | FR-014; Constitution VI; mirror 1B | `apps/worker/netops_worker/devices/sanitize.py` → `mensagem_padrao` cita `docs/runbooks/dispositivo-indisponivel.md`; arquivo **ausente** (existem `conector-indisponivel.md` etc.) | Criar runbook de dispositivo (vereditos FR-013, o que NÃO significa, sem segredos) |
| F2 | — | — | SC-004 | Critérios de marco / plan: gate piloto Renove com equipamento real | **Não-tarefa de implementação** — pendência explícita de piloto; fora de escopo de merge |

### Não elevados a finding (cobertos ou fora de intent)

- T473/T474: `[x]` — confirm-host-identity em `product-api-v1-2.yaml` + `rbac-matrix-2.md`/`packages`; `sync-to-validation-vm.sh` exclui `.env`/`.venv` + quickstart.
- FR-001–023, FR-024–032, SR-001–008: rotas, secret-bridge único, allowlist 3 camadas, jti/lock Redis, vereditos ADR-0021, discovery/adopt, orphan recovery, métrica SC-002, gates worker `devices` 90%, e2e `validar-dispositivo-2.sh` presentes.
- SC-001/SC-007: UX/aceitação com usuários reais — KPI pós-lançamento, não buildáveis aqui.
- SC-002/003/005/006: instrumentação + testes/simuladores cobrem o buildável; medição de campo é operação.
- Plan path drift (`allowlist-eval.ts`, `vendors/`, migrações 0022→0026): função existe noutros paths — sem gap funcional.
- B-005 / B-017 / B-019 / revalidação automática: já declarados fora de escopo em tasks.
- Redis backup/monitoração (plan risco #1): mitigação operacional; sem MUST normativo em FR — não tarefa de código.

## Summary metrics

| Métrica | Valor |
|---------|-------|
| FR defs checadas (Functional Requirements) | 32 |
| SC checados (buildáveis + exclusões) | 8 (SC-001…007, menção SC-010 contexto) |
| Plan decisions / ADRs | Allowlist ADR-0020, Redis ADR-0006, secret ADR-0019, estados ADR-0021, SC-004 piloto |
| Constitution principles | I–VII + Qualidade (não template) |
| Findings missing / partial / contradicts / unrequested | 1 / 0 / 0 / 0 (acionáveis); +1 SC-004 não-tarefa |
| Findings by severity | MEDIUM: 1; CRITICAL/HIGH: 0 |
| Max task ID | T474 |
| Next candidate IDs | T475+ |
| Unchecked real tasks | 0 (só placeholder `T457–T470 Reservados`) |
| Prior Convergence | Phase 11 (T471–T474) todas `[x]` |

## Candidate tasks (NÃO anexadas)

Se o agente pai anexar `## Phase 12: Convergence`:

- [ ] T475 Criar `docs/runbooks/dispositivo-indisponivel.md` espelhando `conector-indisponivel.md`, alinhado aos vereditos FR-013/ADR-0021 e à mensagem de `sanitize.mensagem_padrao` — per FR-014 (missing)

**Não anexar** tarefa para SC-004 (piloto equipamento real).

## Veredito

**`tasks_appended` (candidato)** — 1 finding acionável (F1).  
**Não** `converged` estrito enquanto o runbook referenciado estiver ausente.  
Após T475 (e com SC-004 só como pendência de piloto), re-rodar converge deve resultar **`converged`**.

## Handoff

1. Pai decide anexar Phase 12 + T475 em `tasks.md` (append-only).
2. `/speckit-implement` para T475.
3. SC-004 permanece checklist de piloto Renove — não bloqueia merge.

## Knowledge base labels

`converge-inc2`, `FR-014`, `SC-004-piloto`, `T473`, `T474`, `T475-candidate`, `dispositivo-indisponivel-runbook`, `Phase-11-closed`
