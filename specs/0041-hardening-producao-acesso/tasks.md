# Tasks: Incremento 4.1 — Hardening de Produção e Experiência de Acesso

**Branch**: `feature/inc41-hardening-producao-acesso` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

**Legenda**: `[P]` planejamento · `[I]` implementação · `[E]` execução com confirmação

## Fase 0 — Planejamento

- [x] T700 [P] Criar árvore `specs/0041-hardening-producao-acesso/` (Constitution: rastreabilidade)
- [x] T701 [P] ADR-0027 bootstrap PostgreSQL (FR-072)
- [x] T702 [P] Adendo ADR-0018 INPUT data0 (FR-073)
- [x] T703 [P] Spec/plan/tasks/contratos com D1–D7 (FR-074)

## Fase 1 — W1 Docs

- [x] T710 [I] Corrigir quickstarts web `/api/healthz` → `/api/health` (FR-076, SC-075)
- [x] T711 [I] Documentar bootstrap admin `db/maintenance/provision_demo_org.sh` (FR-076)

## Fase 2 — W2 P0

- [x] T720 [I] Contrato auth/session `erro_interno` (FR-075, SC-074)
- [x] T721 [I] try/catch → `erro_interno` em `apps/web/app/api/auth/login/route.ts` (FR-075, SR-073)
- [x] T722 [I] try/catch → `erro_interno` em GET `apps/web/app/api/session/scope/route.ts` (FR-075)
- [x] T723 [I] Testes unit/contract pós-login e auth-routes (FR-075, SR-010)

## Fase 3 — W3 B-005

- [x] T730 [I] Contrato D1/D2 em `specs/0041-hardening-producao-acesso/contracts/` (FR-074)
- [x] T731 [I] Login navegador `303`+`Location` 1/N/0 (FR-074, SC-073)
- [x] T732 [I] Login API `204` sem corpo (FR-074, SR-075)
- [x] T733 [I] Sessão sem escopo + UI `/sem-escopo` / `/escopo` (FR-074, SR-072, SR-010)
- [x] T734 [I] E2E `apps/web/tests/e2e/login-post.spec.ts` + axe (SC-073)
- [x] T735 [I] Migração `db/migrations/0032_session_escopo_opcional.sql` + `db/migrations/0033_user_scopes_detail.sql` (FR-074, SR-072)

## Fase 4 — W4 B-004

- [x] T740 [I] `deploy/compose/maintenance/backup-logical.sh` (FR-070, SR-070)
- [x] T741 [I] `deploy/compose/maintenance/restore-drill.sh` clone efêmero (FR-070, FR-071)
- [x] T742 [E] Executar drill na VM Linux; medir RTO (SC-070) — `docs/ops/evidence/restore-drill-20261129.md` (`pass`, **14s**, sha256 `003c2ae8…`, lab-a `.82`)
- [x] T743 [E] ~~Operador de Plataforma assina evidência~~ — **descartado — projeto interno** (FR-071)
- [x] T744 [I] Critério W4/documentação em RECOVERY.md (FR-077, SR-071)

## Fase 5 — W5 B-017

- [x] T750 [I] Runbook recreate (FR-072) — `docs/runbooks/recreate-postgres-boot.md` + `db/maintenance/recreate-postgres-boot.sh`
- [x] T751 [E] Executar recreate só com confirmação (FR-077) — `NETOPS_RECREATE_CONFIRM=1`; volume já `netops_boot` oid 10 → `pass_already_boot` + T0; evidência `docs/ops/evidence/recreate-postgres-boot-20261129.md`
- [x] T752 [E] Assert pg_roles (SC-071) — owner NOSUPERUSER/NOBYPASSRLS; boot oid 10; app/admin OK
- [x] T753 [E] Reter T0 (FR-077) — `/var/tmp/netops-t0-retention-20261129.txt` + dump em `/var/tmp/netops-backup-t0/`

## Fase 6 — W6 B-019

- [x] T760 [I] Patch nftables data0 (FR-073) — `host-data-established` + `host-data-sem-acesso` em `netops-isolation.sh`
- [x] T761 [I] Regressão isolation (SC-072) — casos data0 + web→postgres em `test_isolation.sh`; PG `CONECTOU` pós-apply
- [x] T762 [E] Apply com confirmação (FR-077) — `sudo apply.sh` 2026-11-29 (pedido PM nesta sessão)
- [x] T763 [E] Verificar SSH negado (SR-074) — `EHOSTUNREACH` via data0/edge0; evidência `docs/ops/evidence/nftables-data0-20261129.md`

## Fase 7 — Fecho W1–W4

- [x] T770 [I] Atualizar `docs/backlog.md` B-004/B-005 (Constitution: backlog)
- [x] T771 [I] Gates + relatório subfase W1–W4 (Constitution: qualidade) — evidência: commit `1b91c29` + coverage/E2E/drill VM + gates locais 2026-09-06

## Dependências

```
T720–T723 → T730–T735
T740–T744 → T750–T753 (W5 futuro)
T751 e T762: dias civis distintos
```

## Phase 8: Convergence (speckit-converge · 2026-09-05)

Trabalho remanescente após implementação W1–W3 e scaffolding W4, avaliado contra spec/plan/tasks:

- [x] T780 [E] Executar `deploy/compose/maintenance/restore-drill-standalone.sh` com `NETOPS_DRILL_CONFIRM=1` na VM e obter `resultado=pass` + RTO (SC-070, FR-070) — evidência `docs/ops/evidence/restore-drill-20260906.md` (`pass`, 45s, sha256 `77a3bde1…`)
- [x] T781 [E] ~~Operador de Plataforma assinar stub~~ — **descartado — projeto interno** (FR-071, SC-070)
- [x] T782 [I] E2E Playwright `apps/web/tests/e2e/login-post.spec.ts` + axe pós `next build` na VM (SC-073) — 2/2 verdes
- [x] T783 [I] Teste de falha injetada de pool/DB para P0 `erro_interno` (SC-074) — `apps/web/tests/unit/erro-interno-p0.spec.ts` (login e GET scope: URL ausente e porta recusada; corpo só `{ error: erro_interno }`) (`done` 2026-09-28)
- [x] T784 [I] Enrichment OpenBao no drill (hash sanitizado da árvore de storage, sem valores) — `restore-drill-standalone.sh` + evidência `restore-drill-20261129.md` (`storage_tree_sha256=e42ef2b7…`) — (FR-070)
- [x] T785 [P] Nota de divergência FR-006 (1A.1): sessão pode existir temporariamente sem par ativo (D2) — **adendo aplicado** em `specs/001a1-fundacao-operacional-minima/spec.md` (FR-006 a/b, cenário 2b) + contratos 1A.1/4.1 (decisão PM 2026-09-06)
