# Agente A — fase 0 qualidade (produto inteiro) — 2026-09-28

**Tipo:** evidência sanitizada · **Subagente:** A (orquestrador SDD/backlog)  
**Escopo:** produto inteiro — `specs/` (001a1, 001a2, 001b, 002, 003, 004, 0041–0047) · `tasks.md` com `[ ]` · `docs/backlog.md` (itens de código ainda abertos) · títulos em `docs/adr/` · `docs/ops/evidence/campanha-fila-continua-20260925.md` · `docs/ops/evidence/campanha-rodada-20260928-agente-a.md` · PRODUCT-BRIEF 0046/0047  
**Host:** `lab-a` (`.82`) · **sem** push · **sem** cofre/`.env`/PEM/JWT/`kv get` · **sem** I/O Forti `.86` / CML / RouterOS / RB5009 / Proxmox / produção

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-28 (`date -u` → Mon Sep 28 02:26:45 UTC 2026 na leitura; commit desta evidência depois) |
| leitura_inicial | `ba37283` (`ba37283e3461d75d64eff0b8d8fbc9d477439b61`) · `main` ahead **274** · working tree limpa |
| pai_deste_stub | `1c3e5e8` — entrou durante a auditoria: `test(auth): cobrir erro_interno quando o pool falha (T783)` |
| branch | `main` · sem push |
| veredito | **CAMPANHA_CONTINUA** · `CHECKPOINT_AGUARDANDO_EXTERNO` · `LOCAL_DEV_READY_EXTERNAL_PENDENCIES` |
| NOW | **vazio** |
| regra | EXTERNAL ≠ encerramento · **não** fechar T1407 · **não** alterar B-037-E3 · **não** marcar EXTERNAL como DONE · **sem** Phase artificial · **sem** editar PRODUCT-BRIEF nem `tasks.md` nesta passagem |

Matriz anterior (tip `3057a58`, só 0046/0047): `campanha-rodada-20260928-agente-a.md`. O único NOW daquela rodada (célula live do brief 0047 citando T1422) fechou em `ba37283`. Esta passagem reabre o inventário no produto inteiro e não reabre esse DONE.

`git log --oneline -30` na leitura inicial: `ba37283` … `6150ee8`. Entre `f3da8bb` / `6d129e3` e `ba37283` os commits são documentação. Durante esta passagem entrou `1c3e5e8` (teste T783 + checkbox em `tasks.md` 0041 + checklist). Este stub não edita PRODUCT-BRIEF nem `tasks.md`.

---

## NOW (arquivo + comportamento ausente ou incorreto + evidência no disco)

| # | Item | Arquivo | O que falta |
|---|------|---------|-------------|
| — | — | — | **Vazio.** Nenhum gap de código ou de teste inequívoco sobre comportamento já existente. Checkbox `[ ]` com teste/código no disco ficou **DONE** (abaixo), não NOW. |

---

## EXTERNAL_DEFERRED (não converter)

| Item | Estado no tip | Evidência | Por que não é NOW |
|------|---------------|-----------|-------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | Alias RO Forti com metadata ativa; valor operacional 404 no pré-voo | `docs/ops/evidence/f2-fortigate-sc-ftg-w-preflight-20260925.md` | Reseed pela UI/cofre. Sem leitura de cofre nesta rodada. |
| `PENDING_SOD_EXECUTOR` | Formulário §6 sem 3º executor | mesmo pré-voo · `docs/runbooks/sc-ftg-w-address-object-human-decision.md` §6 | Humano / admin plataforma. |
| Janela live SC-FTG-W | Pré-voo 2026-09-25 não se revalida em 2026-09-28 | pré-voo · `f2-fortigate-sc-ftg-w-reassess-window-20260925.md` | Exige pré-voo real. `WINDOW_OPEN` daquele dia não permanece aberto. |
| **T1407** | `[ ]` duas vezes (Phase 4 e Phase 6). Sessão **não** iniciada | `specs/0047-lab-fortios-leitura/tasks.md` | Live 3+1. **Não fechar.** |
| **B-037-E3** | `PENDING_OFFLINE` | `docs/backlog.md` · `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md` | Prova no equipamento RouterOS. **Não alterar.** |
| `PENDING_OPERATOR_TTY` | Reset admin interativo em aberto | `docs/ops/evidence/f1-admin-password-rotation-20260921.md` | TTY humano. |
| Aprovação PM | **B-025** (commit só quando autorizado) · **B-030** (TX no launch, proposta) · **B-043** / **B-043b** (copy, proposta) · **T781** / **T743** (assinatura do drill) · **B-017** / W5 (recriar volume) · **B-033** rotação do bootstrap | `docs/backlog.md` · `specs/0041-hardening-producao-acesso/tasks.md` · `docs/ops/evidence/restore-drill-20260906.md` | Decisão humana. Não inventar aprovação nem assinatura. |
| B-038-CML-WRITE unbound | Alias WRITE CML ativa sem device; RETAIN | `docs/backlog.md` B-038-CML-WRITE | Decisão PM. |
| B-045c residual **DEFERRED_SCOPE** | EXTRACT_MINIMAL já no tip; CRUD/bind/AWX/trap unificados adiados | `docs/ops/evidence/b045c-write-cleanup-20260925.md` | Fora do extrato mínimo. |
| `GO_REAL_SESSION` Forti | **NO_GO** enquanto qualquer EXTERNAL Forti permanecer | pré-voo · `f2-sc-ftg-w-security-review-bcd-20260925.md` | Depende dos itens Forti acima. |

Pré-check RO objeto (fase D) permanece **BLOCKED** por RO + SoD + janela revalidada.

---

## DONE (gap já coberto no disco — não reabrir)

| Família | Prova |
|---------|--------|
| Specs **0042, 0043, 0044, 0045, 0046** | `tasks.md` sem `[ ]` |
| Spec **0047** salvo T1407 | T1330–T1422 `[x]` · únicos `[ ]` são as duas linhas T1407 |
| Specs **001a1, 001b, 002, 003** | `tasks.md` sem `[ ]` de implementação (002 só reserva T457–T470) |
| **T1422** e brief 0047 §4 | tasks `[x]` · brief linha «T1422 hash PG» **DONE** (`ba37283`) · célula live **não** lista T1422 |
| Brief **0046** §4 | F1 PASS · F2 só `iosxe-l2-cand-lab` · `F2_UNSUPPORTED_ON_IOL` · B-037-E3 não bloqueia o brief |
| SC-FTG-W código/sim/UX/catálogo | commits `f3da8bb` · `2a1d104` · `bf6b11d` · `6d129e3` · evidências `h-f2-*` · `b044-*` · `b045a-*` · `b045b-*` |
| **T783** / SC-074 | Em `ba37283` o catch já existia (`login/route.ts`, `session/scope/route.ts`) e o teste **não** estava no git (`[ ]`). `1c3e5e8` adicionou `apps/web/tests/unit/erro-interno-p0.spec.ts` e marcou T783 `[x]`. No pai deste stub o gap está coberto. **Não reabrir.** |
| **T742** drill | Supersedido por T780 `[x]` + `restore-drill-20260906.md` (`pass`). Assinatura permanece T781 (EXTERNAL). |
| **B-027** | T947 `[x]` em `specs/0043-automacao-governada-corte-b/tasks.md`. A frase do backlog «implementar em W7» está atrasada. |
| **B-013** (código) | `db/migrations/0016_audit_escopo_coerente.sql` + `tests/integration/audit-escopo-coerente.spec.ts`. O corpo do backlog marca RESOLVIDO. |
| **B-032 / T1250 / T1251** | tasks 0045 `[x]` · evidência SC-134-R. A prosa antiga de B-032/B-034 («bloqueado até alias») não é o estado do tip. |
| **B-034, B-035, B-036, B-037 plataforma, B-044, B-045a/b** | cabeçalhos RESOLVIDO / feito / EXTRACT ou DEFERRED_ROI com evidência |
| Coverage `.80` / E2E `.81` | `campanha-coverage-gate-bcd-20260925.md` **PASS** 81.57% · `campanha-e2e-axe-bcd-20260925.md` **PASS** 31/11 |
| Observações F-M2…F-L6 | Parecer B/C/D: sem bypass. F-L4 e F-M4 já classificados como observação fail-closed na rodada `3057a58`. |

---

## SUPERSEDED

| Item | Substituído por |
|------|-----------------|
| NOW da rodada Agente A em `3057a58` (brief 0047 citava T1422) | `ba37283` · brief §4 |
| T1422 como EXTERNAL corrente | tasks `[x]` + evidência T1422_PASS. Snapshots de 2026-09-25 que ainda dizem «T1422 EXTERNAL» são registro histórico — não reescrever. |
| `PENDING_WINDOW_NOT_OPEN` do pré-voo 11:45Z como estado eterno | reassess daquele dia; em 2026-09-28 a janela **revalida** (EXTERNAL) |
| T783 `[ ]` na leitura de `ba37283` | `1c3e5e8` (teste + `[x]`). Não é NOW no pai deste stub. |
| Checkbox T742 `[ ]` como drill por executar | T780 + evidência `pass` |
| Roadmap 2026-09-06 que ainda lista **B-013** como bloqueador de código | migração 0016. O roadmap de 2026-09-18 já pede reconciliar na promoção. Snapshot histórico — não reescrever. |
| Roadmap 2026-09-18 «Phase 6 aberto» (T1257…) | tasks 0045 todas `[x]` · B-037 plataforma feito. Seção datada — não reescrever. |
| Prosa B-032/B-034 «T1250 bloqueado» | tasks `[x]` + SC-134-R. O fechamento vive em B-037. |
| Frase em `specs/001a2-…/tasks.md` «repositório remoto ainda não existe» (nota de T193) | `origin/main` e `.github/workflows/ci.yml` (T107 `[x]`) existem. O desenho do gate nftables (ADR-0014) continua fora — ver OUT_OF_SCOPE. Não editar `tasks.md` aqui. |
| «Próximo NOW-OPS: E2E» no stub de coverage | E2E PASS |

---

## OUT_OF_SCOPE (desta passagem)

| Item | Nota |
|------|------|
| **T634, T635, T636** | Marcados **backlog** no `tasks.md` do Copiloto. Pós-MVP no roadmap. Não são defeito do tip. |
| **T639** | `[x]` com produção bloqueada até DPA. EXTERNAL de produto, não código faltante. |
| **T193** | `[P]` desenhar ADR-0014 **sem** implementar o workflow. `docs/adr/0014-…` não existe. A nota da spec condiciona o gate de isolamento a runner self-hosted (nftables). Novo ADR fica fora desta fase 0. |
| **T457–T470** | Numeração reservada, não tarefa. |
| **T750–T753** (W5) · **T760–T763** (W6) | `tasks.md` 0041: «NÃO neste marco». Recreate de papéis e patch nftables exigem confirmação e não são lab desta campanha. |
| **T784** | Enrichment OpenBao no drill. `restore-drill-standalone.sh` declara de propósito `hash N/A` / PG-only e aponta `RECOVERY.md`. FR-070 do cofre não está reivindicado como feito. Roadmap: convergência 0041 / próximo release. Não é teste faltando sobre comportamento já entregue. Snapshot de cofre não entra nesta passagem. |
| **B-001, B-003, B-006, B-008, B-009** (gate de paridade OpenAPI), **B-019, B-020, B-021, B-022** | Adiados com decisão registrada (pós-MVP, spec/ADR, ou marco fechado). |
| **B-026, B-028** | PM: próximo release / próximo pacote UX. Não puxar para NOW. |
| Checklists `[ ]` (001a1, 001b, 004, 0041, 0042, 0045 Fase B, 0047 `sc-ftg-r-leitura`) | Perguntas de spec ou checklist de sessão. Não são fila de código. Planos W0 com `[ ]` já tratados como checklist na rodada anterior. |
| Novo L2 CML · métricas F2 · F-M4 como auditoria nova | RESEARCH. Inventar ação `automation.f2_fortios_cleanup.*` viola o teste fail-closed. |
| I/O live e reescrita de evidências históricas | Proibido. |

---

## ADRs (só títulos)

Lidos os títulos `docs/adr/0001`–`0039` (não há `0014`). Aplicáveis ao tip de lab/automação: **0016, 0018, 0019, 0020, 0021, 0028–0039**. Nenhum título aponta decisão aceita cujo comportamento esteja ausente num `tasks.md` já `[x]`. ADR novo (0014) não foi criado.

---

## O que foi auditado e descartado como NOW

| Candidato | Por que não entrou em NOW |
|-----------|---------------------------|
| T783 na leitura de `ba37283` | Único candidato a NOW (SC-074 sem teste injetado; catch já no código). Fechado por `1c3e5e8` antes deste stub. Não duplicar. |
| T784 hash OpenBao | Ausência declarada no standalone; marco seguinte; mexe em cofre. |
| T193 / ADR-0014 | Planejamento condicionado a runner self-hosted. Remoto já existe; isso não cria o gate nftables. |
| T750–T763 | Fora do marco 0041; W5 bloqueado por T781 + PM; W6 é firewall de host. |
| B-025, B-030, B-043, T781, B-017, CML WRITE | Aprovação ou decisão humana — lista EXTERNAL. |
| B-026 / B-028 | Escopo de release seguinte, confirmado pelo PM. |
| B-027 «implementar» | T947 já `[x]`. |
| B-013 no roadmap de 06/09 | Código resolvido na 0016. Snapshot de classificação. |
| B-032 «T1250 bloqueado» | Tasks e evidência SC-134-R fecham o item. |
| F-L4 `name_conflict` · F-M4 cleanup audit | Comportamento intencional e testado (rodada `3057a58`). |
| Brief 0046/0047 | 0046 alinhado. 0047 §4 já sem T1422 na lista de bloqueio (`ba37283`). |
| Checklists e planos com `[ ]` | Não são comportamento incorreto no tip. |

---

## Specs — outcome neste tip

| Spec | Outcome |
|------|---------|
| 001a1 · 001b · 002 · 003 · 004 (código) | tasks de implementação `[x]` · residuais de produto em OUT_OF_SCOPE ou EXTERNAL (T639 DPA, T634–T636 backlog) |
| 001a2 | código `[x]` · **T193** OUT_OF_SCOPE (ADR de runner) |
| **0041** | W1–W4 e T780/T782/T785 feitos · T783 **DONE** em `1c3e5e8` · T781 EXTERNAL · T784 e W5/W6 OUT_OF_SCOPE |
| **0042 · 0043 · 0044** | tasks `[x]` · B-025/B-030/B-043 EXTERNAL |
| **0045** | plataforma **converged** · **B-037-E3** `PENDING_OFFLINE` |
| **0046** | **converged** · residual externo CML WRITE (PM) e B-037-E3 (não bloqueia 0046) |
| **0047** | código/sim/catálogo/UX **converged** · live **EXTERNAL_DEFERRED** (T1407) · NOW vazio |

---

## Confirmações

- [x] Sem Phase Spec Kit em `tasks.md`
- [x] PRODUCT-BRIEF e `tasks.md` não editados
- [x] T1407 permanece `[ ]` · B-037-E3 não editado
- [x] EXTERNAL não marcado DONE
- [x] Sem push / merge
- [x] Sem segredo, FP TLS completo, IP de bancada, `.env`, PEM, JWT
- [x] Sem I/O `.86` / CML / RouterOS / RB5009 / Proxmox / produção
- [x] **CAMPANHA_CONTINUA** · NOW **vazio**
