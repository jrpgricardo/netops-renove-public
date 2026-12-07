# Quality Checklist — Incremento 4.1

**Purpose**: Gates e controles operacionais do hardening de produção / acesso  
**Created**: 2026-09-05  
**Spec**: [../spec.md](../spec.md) · **Plan**: [../plan.md](../plan.md) · **Tasks**: [../tasks.md](../tasks.md)

## Documentação (este marco)

- [ ] `quickstart.md` usa `GET /api/health` (não `healthz` na web) — SC-006
- [ ] Bootstrap aponta `db/maintenance/provision_demo_org.sh` / `.ts` sem alterar o script
- [ ] `data-model.md` declara zero entidades de domínio novas + invariantes de papéis
- [ ] Ponteiros a `RECOVERY.md`, B-004 (W4) e B-017 (W5) presentes
- [ ] Nenhuma pré-autorização de W5/W6 nos artefatos (D7)

## Gates de código (quando houver implementação W1–W3)

Rodar no Mac (unit/contrato/lint) ou na VM Linux quando o gate exigir Docker/Testcontainers — **nunca** via OrbStack/`mac-host` para suíte pesada NetOps.

| Gate | Comando | Obrigatório se… |
|---|---|---|
| Tipos | `pnpm --filter web typecheck` | diff em `apps/web` |
| Lint | `pnpm --filter web lint` | idem |
| Unidade | `pnpm --filter web test:unit` | idem |
| Contrato | `pnpm --filter web test:contract` | mudança de OpenAPI / matriz RBAC |
| Rastreabilidade | `pnpm --filter web trace:check` | tasks/spec |
| Segredos | `gitleaks dir . --no-banner` | qualquer commit proposto |
| Integração | `pnpm --filter web test:integration` | **só VM Linux** `10.0.2.10` |
| Cobertura | `pnpm --filter web coverage:gate` | **só VM**, se tocado módulo no piso |
| Worker | `apps/worker/gates.sh` | só se diff em worker |
| Isolamento host | `deploy/host-firewall/tests/test_isolation.sh` | **só VM**, pós-W6 |

- [ ] Gates aplicáveis verdes com saída registrada antes de marcar tarefa concluída
- [ ] Sem reduzir piso, `noqa` injustificado, skip de gitleaks ou teste desabilitado para “passar”

## Sequência operacional W4 → W5 → W6

### W4 — Drill B-004 (mensal)

- [ ] Clone **efêmero isolado** na VM Linux (D4)
- [ ] Restore alinhado a `RECOVERY.md` (PG + cofre tratados em separado)
- [ ] Evidência sanitizada em `docs/ops/evidence/` + assinatura Operador de Plataforma
- [ ] Resultado `pass` no ciclo corrente **antes** de considerar W5
- [ ] Em `fail`: W5 permanece bloqueado; registrar e não improvisar promote

### W5 — Recreate volume / B-017

- [ ] **W4 aprovado no ciclo corrente**
- [ ] Backup **T0** validado e **retido** (não apagar após sucesso)
- [ ] **Confirmação explícita** do responsável no momento da execução (D7) — checklist de planejamento **não** conta
- [ ] Restore de **dump validado** no volume novo (D3) — não volume vazio persistente
- [ ] Assert: `netops_owner` sem `rolsuper` / `rolbypassrls`; web como `netops_app`
- [ ] Plano de rollback para T0 documentado e exercitável

### W6 — INPUT `netops-data0` / B-019

- [ ] **Dia civil distinto** de W5 (FR-008)
- [ ] **Confirmação explícita** na execução (D7)
- [ ] PG:5432 e OpenBao:8200 alcançáveis; SSH/outros via data0 negados (SC-003)
- [ ] Regressão edge/worker conforme suíte de isolamento

## Checagens de rollback

- [ ] T0 localizado (hash/caminho) e legível pelo procedimento de restore
- [ ] Critério de aborto escrito (ex.: migrate 0018 falha, health não persiste)
- [ ] Nenhum passo de “limpeza” que destrua T0 ou o único dump validado
- [ ] Lacuna de auditoria entre dump e falha **declarada** se applicable (`RECOVERY.md`)
- [ ] W6: ruleset pré-change versionado e caminho de restore ensaiado em papel

## Proibições explícitas (Constitution / spec)

- [ ] **Sem** `docker system prune` / `volume prune` / `image prune` / `builder prune` / `container prune`
- [ ] **Sem** `docker compose down -v` sem confirmação **nomeada** na execução
- [ ] **Sem** `rm -rf` fora de diretório temporário da sessão
- [ ] **Sem** pré-autorizar W5/W6 neste checklist
- [ ] ENOSPC → parar e diagnosticar; prune **não** é resposta automática

## Contratos e segurança (W2–W3)

- [ ] Contrato atualizado **antes** do código (D1 / B-005)
- [ ] Navegador: `303` + `Location`; API: `204` sem corpo — nunca `204+Location` como redirect
- [ ] Zero pares: sessão válida + UI sem vazamento de outras orgs (D2 / SR-041-03)
- [x] Infra down → `erro_interno` sanitizado em login e GET scope (FR-006 / SC-005) — T783 `erro-interno-p0.spec.ts` (2026-09-28)
- [ ] Evidências e fixtures sem segredos reais

## Fora de escopo (verificar ausência)

- [ ] Sem LLM real / DPA, AWX ou escrita em equipamento neste incremento
- [ ] Sem volume vazio como migração persistente (D3)
- [ ] Não marcar W4–W6 verdes sem saída real na VM
