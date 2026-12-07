# Agente A — reconciliação 0046/0047 — 2026-09-28

**Tipo:** evidência sanitizada · **Subagente:** A (somente documentação e classificação)  
**Escopo:** `specs/0046` · `specs/0047` (`spec.md`, `plan.md`, `tasks.md`) · `docs/backlog.md` · `docs/reports/2026-09-25-sdd-reconciliation-campanha.md` · `docs/ops/evidence/campanha-fila-continua-20260925.md` · evidências SC-FTG-W de 2026-09-25  
**Host:** `lab-a` (`.82`) · **sem** push · **sem** cofre/`.env`/PEM/JWT · **sem** I/O Forti `.86` / CML / RouterOS / RB5009 / Proxmox / produção

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-28 (`date -u` → Mon Sep 28 01:54:11 UTC 2026) |
| tip_lido | `3057a58` (`3057a58160224c0156385de95c4f31f2e1a1295b`) |
| branch | `main` · ahead `origin/main` **272** · working tree limpa antes deste stub |
| veredito | **CAMPANHA_CONTINUA** · `CHECKPOINT_AGUARDANDO_EXTERNO` · `LOCAL_DEV_READY_EXTERNAL_PENDENCIES` |
| regra | EXTERNAL ≠ encerramento · **não** fechar T1407 · **não** alterar B-037-E3 · **não** marcar EXTERNAL como DONE · **sem** Phase artificial em `tasks.md` |

Matriz anterior (tip `f3da8bb`): `campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md` · fila `campanha-fila-continua-20260925.md`.  
Commits de docs pós-`f3da8bb` já no tip: `6d129e3` · `bf8f7d8` · `7115d4f` · `588a91b` · `cffde55` · `3057a58`. Nenhum deles altera runtime.

---

## NOW (implementável sem humano, cofre ou I/O live)

| # | Item | Arquivo-evidência | O que falta |
|---|------|-------------------|-------------|
| 1 | Célula operacional do brief 0047 ainda trata **T1422** como bloqueio live | `specs/0047-lab-fortios-leitura/PRODUCT-BRIEF.md` §4, linha «Live SC-FTG-W» (`dd5e4eb`, 2026-09-25T09:02Z, anterior a T1422) | A célula lista `T1422 hash PG` junto de RO reseed · SoD · janela · T1407. No tip, T1422 está `[x]` em `specs/0047-lab-fortios-leitura/tasks.md` (Phase 6) e **DONE** no backlog (`B-038-FTG-HASH`, `b677f24`/`ff0eee6`). Falta retirar T1422 dessa lista de bloqueio corrente. O cabeçalho do mesmo brief (RO + SoD + janela) já não cita T1422. |

Não há segundo gap de código. Hipóteses auditadas abaixo estão **DONE** ou fora de NOW.

---

## EXTERNAL_DEFERRED (não converter em PASS)

| Item | Estado no tip | Evidência | Por que não é NOW |
|------|---------------|-----------|-------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | Cofre operacional do alias RO em 404 no pré-voo; metadata ativa | `docs/ops/evidence/f2-fortigate-sc-ftg-w-preflight-20260925.md` | Reseed pela UI/cofre. Sem leitura de cofre nesta rodada. |
| `PENDING_SOD_EXECUTOR` | Formulário §6 sem 3º executor | mesmo pré-voo · `docs/runbooks/sc-ftg-w-address-object-human-decision.md` §6 | Humano / admin plataforma. |
| Revalidação de janela no pré-voo | Pré-voo 2026-09-25T11:45Z: janela **não** aberta. Reassess posterior `WINDOW_OPEN` **não** vale em 2026-09-28 | pré-voo · `f2-fortigate-sc-ftg-w-reassess-window-20260925.md` | Janela de 2026-09-25 não se revalida por documento. Exige pré-voo real. |
| **T1407** | `[ ]` duas vezes (Phase 4 e Phase 6). Sessão **não** iniciada | `specs/0047-lab-fortios-leitura/tasks.md` | Pré-voo real verde antes de create/rollback live. **Não fechar.** |
| **B-037-E3** | `PENDING_OFFLINE` | `docs/backlog.md` · `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md` | Prova no equipamento RouterOS. **Não alterar.** |
| `PENDING_OPERATOR_TTY` | Reset admin interativo em aberto | `docs/ops/evidence/f1-admin-password-rotation-20260921.md` | TTY humano. |
| B-038-CML-WRITE unbound | Alias WRITE CML ativa sem device; RETAIN | `docs/backlog.md` B-038-CML-WRITE | Decisão PM. |
| `GO_REAL_SESSION` Forti | **NO_GO** enquanto qualquer EXTERNAL Forti permanecer | pré-voo · `f2-sc-ftg-w-security-review-bcd-20260925.md` | Depende dos itens acima. |
| **B-025** | Pronto para commit só quando autorizado | `docs/backlog.md` | Autorização explícita. Não inventar aprovação. |
| B-045c residual **DEFERRED_SCOPE** | EXTRACT_MINIMAL já no tip; CRUD/bind/AWX/trap unificados adiados | `docs/ops/evidence/b045c-write-cleanup-20260925.md` | Fora do que o extrato mínimo fechou. |

Pré-check RO objeto (fase D do pré-voo) permanece **BLOCKED** por RO + SoD + janela revalidada. Não é NOW.

---

## DONE (gap já coberto no tip — não reabrir)

| Item | Prova no disco |
|------|----------------|
| **T1422** catálogo PG | `tasks.md` 0047 `[x]` · `f2-t1422-catalog-republish-20260925.md` · backlog B-038-FTG-HASH **DONE** · fila contínua **DONE** |
| **H-F2-L1** DomainError 409 | `h-f2-l1-domain-error-write-ausente-20260925.md` · fila **SUPERSEDED** «NOW H-F2-L1» |
| H-F2-M1 / M2 / L2 · B-044 · B-044-F2 · B-045a/b | evidências `h-f2-*` · `b044-*` · `b045a-*` · `b045b-*` · SDD §2.1 |
| T1421 rebuild AWX | `f2-fortigate-awx-rebuild-playbooks-20260925.md` · tasks `[x]` |
| Simulador Address Object: 404, resposta parcial, falha de rollback | `deploy/compose/tests/simuladores/devices/test_servidor_fortios_address.py`: `test_address_partial_mode_does_not_persist` (GET 404), `test_address_rollback_fail_partial_leaves_object`, create/rollback ausente com assert 404 · tasks T1416 `[x]` |
| UI sim ≠ live | `apps/web/components/devices/f2-fortios-readiness-panel.tsx` distingue DEV_READY e `NO_GO_REAL_SESSION` / `GO_REAL_SESSION` · `6d129e3` · testes `f2-fortios-security-negatives.spec.ts` («DEV_READY não implica GO live») |
| Classificador `address_ownership_conflict` → `kind: name_conflict` | Intencional e fail-closed. Simulador responde 409 `address_ownership_conflict` quando o nome já existe com ownership ausente ou diferente (`servidor_fortios_policy.py`). O classificador preserva `detail` e devolve `ok: false` (`f2-fortios-address-convergence.ts`). O teste `f2-fortios-address-convergence.spec.ts` espera `kind: "name_conflict"`. Não há contrato em `specs/0047/…/contracts/` que exija kind `ownership_conflict`. 403 de marker divergente já usa `ownership_incorrect`. F-L4 no parecer B/C/D é observação baixa («ainda `ok: false`»), não defeito. |
| Cleanup audit dedicado `automation.f2_fortios_cleanup.*` | A spec 0047 US-F4 pede `cleanup_confirmed` de allowlist (T1354 `[x]`). Não pede ação de auditoria nova. O teste `observability-write-session-audit-negatives.spec.ts` exige que a allowlist **não** tenha `automation.f2_fortios_cleanup.*` (fail-closed se inventada). Snapshot já existe em `f2-fortios-cleanup-precheck.ts` / B-045c. F-M4 = observação, não tarefa. |
| Coverage `.80` / E2E `.81` pós B/C/D | `campanha-coverage-gate-bcd-20260925.md` **PASS** 81.57% (`cffde55`) · `campanha-e2e-axe-bcd-20260925.md` **PASS** 31/11 (`3057a58`) |
| Spec **0046** tasks | 100% `[x]` · F1 PASS · F2 L2 só em `iosxe-l2-cand-lab` · brief 0046 §4 alinhado |
| Spec **0047** tasks salvo T1407 | T1330–T1422 `[x]` · únicos `[ ]` são as duas linhas T1407 |

---

## SUPERSEDED

| Item | Substituído por |
|------|-----------------|
| T1422 como EXTERNAL corrente | tasks `[x]` + evidência T1422_PASS. Snapshots de época que ainda dizem «T1422 EXTERNAL» (`campanha-sdd-reconcile-20260925.md`, `e1c-fila-pos-hf2-20260925.md`, `docs-e1b-sdd-matrix-20260925.md`, pré-voo agente C) são registro histórico — não reescrever. |
| NOW H-F2-L1 | evidência H-F2-L1 · fila |
| `PENDING_WINDOW_NOT_OPEN` do pré-voo 11:45Z como estado eterno | reassess `WINDOW_OPEN` naquele dia; em 2026-09-28 a janela **revalida** (EXTERNAL), não permanece «not open» de 25/09 nem «open» permanente |
| Matriz Agente E tip `3310917` / `f3da8bb` «NOW vazio» como tip corrente | este stub (o vazio de `f3da8bb` não viu a célula stale do brief) |
| `plan.md` / checklists F1 de 0046 e 0047 com `[ ]` de W0 | tasks `[x]` + evidências `b038-f1-*`. São plano/checklist de sessão, não fila aberta. **Sem** Phase nova. |
| Stub `sc-cml-r-leitura-PENDING.md` «nó ainda não PASS» | cabeçalho do próprio stub: histórico superseded · `b038-f1-cml-iosxe-20260922.md` **PASS** |
| «Próximo NOW-OPS: E2E» em `campanha-coverage-gate-bcd-20260925.md` | E2E PASS em `campanha-e2e-axe-bcd-20260925.md` |
| D2 hash AWX antes do catálogo PG | T1422 DONE |

---

## OUT_OF_SCOPE (desta rodada)

| Item | Nota |
|------|------|
| B-026 · B-028 · B-030 · B-043 / B-043b | Backlog «próximo release» / proposta PM. Não são gap 0046/0047 no tip. |
| Novo L2 CML · métricas F2 | RESEARCH na fila. Sem evidência de teste ausente. |
| F-M4 como feature de auditoria nova | Inventar a ação violaria o teste fail-closed. Ver DONE. |
| I/O live SC-FTG-W / SC-CML / RouterOS / `.86` | Proibido nesta rodada. |
| Reescrever evidências históricas de 2026-09-25 | Falsificaria o registro da época. |

---

## Specs

| Spec | Outcome neste tip |
|------|-------------------|
| **0046** | **converged** — tasks todas `[x]` · brief §4 factual · residual externo só B-037-E3 (não bloqueia 0046) e CML WRITE (PM) |
| **0047** | código/sim/catálogo/UX **converged** · live **EXTERNAL_DEFERRED** (T1407 `[ ]`) · **um** NOW de doc: brief §4 ainda cita T1422 · **sem** Phase artificial |
| **0045** | plataforma converged · **B-037-E3** permanece `PENDING_OFFLINE` |

SDD `docs/reports/2026-09-25-sdd-reconciliation-campanha.md` §7 e a fila contínua já dizem T1422 **DONE** e NOW vazio no tip `f3da8bb`. Este stub não reabre esses DONE. A única divergência viva de spec é a célula do PRODUCT-BRIEF 0047.

---

## Confirmações

- [x] Sem Phase Spec Kit em `tasks.md`
- [x] T1407 permanece `[ ]` · B-037-E3 não editado
- [x] EXTERNAL não marcado DONE
- [x] Sem push / merge
- [x] Sem segredo, FP TLS completo, IP de bancada, `.env`, PEM, JWT
- [x] Sem I/O `.86` / CML / RouterOS / RB5009 / Proxmox / produção
- [x] **CAMPANHA_CONTINUA**

---

## Fechamento do NOW (integrador, 2026-09-28)

A célula «Live SC-FTG-W» de `PRODUCT-BRIEF.md` §4 deixou de listar T1422. A linha nova registra T1422 **DONE** (`b677f24` / `ff0eee6`). RO, SoD, janela e T1407 permanecem `EXTERNAL_DEFERRED`. Sem Phase em `tasks.md`. Sem reexecução de pré-voo.

**NOW após o fechamento:** vazio. **Converge:** sem append — o único `[ ]` de 0047 já é T1407, duas vezes, e é `EXTERNAL_DEFERRED`.
