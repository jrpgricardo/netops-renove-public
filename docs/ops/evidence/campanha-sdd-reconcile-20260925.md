# E1 — Reconciliação SDD / roadmap (campanha contínua) — 2026-09-25

**Tipo:** evidência sanitizada · **Subagente:** E1  
**Escopo:** SDD/Spec Kit · PRD · roadmap · ADRs · specs/tasks 0045–0047 · backlog · fila contínua  
**Host tip:** `lab-a` (`.82`) · branch `main` · **sem** push · **sem** Spec Kit Phase artificial · **sem** encerrar campanha

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T10:11Z |
| tip_lido | `57a383a` (+ working tree paralelo C3 untracked — fora deste stub) |
| matriz_prévia | `docs/reports/2026-09-25-sdd-reconciliation-campanha.md` |
| fila_prévia | `docs/ops/evidence/campanha-fila-continua-20260925.md` |
| successor | **Docs-E1b** · `docs/ops/evidence/docs-e1b-sdd-matrix-20260925.md` · tip matriz `d59e400` (NOW E1 superseded; H-F2-L1 residual) |
| veredito | **CAMPANHA_CONTINUA** · EXTERNAL ≠ encerramento · `LOCAL_DEV_READY_EXTERNAL_PENDENCIES` (código) |

---

## 1. Fontes lidas (factuais)

| Família | Artefato | Nota |
|---------|----------|------|
| Constituição | `.specify/memory/constitution.md` | Observabilidade = superfície de produto (VI) |
| PRD | `docs/product/PRD-NetOps-MVP.md` | Não alterado |
| Roadmap | `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md` | Histórico; B-037/B-038 supersedidos por evidências datadas |
| Matriz SDD | `docs/reports/2026-09-25-sdd-reconciliation-campanha.md` | Pré A–D contínuo; T1329/brief 0047 já fechados no tip |
| Release local | `docs/reports/2026-09-25-release-readiness-local.md` | Sem release remoto |
| Backlog | `docs/backlog.md` | B-037-E3 · B-038 · B-044 remediado · B-045 · EXTERNAL FTG |
| Specs | `specs/0045` / `0046` / `0047` / `f1-lab-readiness-common` | 0045/0046 tasks `[x]`; 0047 abertos **só** T1407 · T1422 |
| ADRs | `docs/adr/` (lab/AWX/allowlist/Forti) | Sem ADR novo nesta fatia |
| Evidências A–D | fila + stubs B-044 / C2 / D1 / A3 E2E | Ver §2 DONE |

**Converge:** 0045/0046/0047 **sem** `## Phase N: Convergence` nova — gaps restantes = EXTERNAL ou NOW código já nomeado (B-045 · H-F2-M* · C3/D3).

---

## 2. Fila reconciliada (pós A–D)

### DONE (código/docs + evidência no tip)

| ID | Item | Evidência / tip |
|----|------|-----------------|
| A1–A3 | E2E recovery + gates full `.81` 31/11 skip | `campanha-fila-continua-20260925.md` · `8809793` |
| A2 | UX/a11y F1/F2 + contraste Copiloto | `0c8eab8` · `eca709b` |
| B | B-044 SC-134 `device_id` fail-closed | `b044-sc134-device-id-fail-closed-20260925.md` · `1feb2d9` |
| C1 | Migrations 0051–0054 idempotência | `29c5c8f` |
| C2 | Semântica comum conectores (CML/IOS-XE/Forti/RouterOS) | `c2-semantica-comum-conectores-20260925.md` · `0b487e9` |
| D1 | Forti sim avançada SC-FTG-W Address Object | `f2-fortigate-address-object-sim-advanced-d1-20260925.md` · `df6b220` |
| Docs | T1329 PRODUCT-BRIEF 0046 · §4 PRODUCT-BRIEF 0047 | `30618ed` · `dd5e4eb` |
| Ops | T1421 rebuild AWX hashes address_object | `f2-fortigate-awx-rebuild-playbooks-20260925.md` |
| SDD-v1 | Matriz SDD / tasks F1–F2 reconciliados | `2026-09-25-sdd-reconciliation-campanha.md` |
| Sec | Parecer final segurança (GO merge local / NO-GO live) | `campanha-security-parecer-final-20260925.md` |
| **E1** | Esta reconciliação fila (stub) | este ficheiro |

### NOW — implementável **sem** humano (código/docs lab Autonomia)

> Critério: zero reseed cofre, zero 3º ator SoD, zero janela UTC, zero I/O `.86`/bancada offline, zero decisão PM de retenção. Gates locais na fatia.

| # | Iniciativa | Spec / origem | Aceite mínimo |
|---|------------|---------------|---------------|
| **C3** | Observabilidade — allowlist/redact/correlação auditoria sessões WRITE (SC-134 / F2 CML / F2 Forti); sem eco de segredo | Constitution VI · FR-037 · paralelo em curso | unit negativos verdes; `gitleaks` fatia; evidência sanitizada |
| **D3** | UX Forti — copy/estados para códigos `PRECHECK_*` novos (`PLAYBOOK_HASH_DIVERGE`, `RO_VAULT_UNAVAILABLE`, `SESSION_EXPIRED`) + painel honesto DEV vs live | 0047 · `f2-fortios-readiness` | unit/contract copy; sem mutação live |
| **H-F2-M1** | `f2-fortios-write-binding.ts` trap/finally (paridade CML) + audit | parecer H/C | unit + sem bind persistente fora de sessão |
| **B-044-F2** | Fail-closed `device_id` em create/match sessão F2 CML **e** Forti (residual B-044) | backlog B-044 residual | create exige UUID; match live só UUID exato; histórico nullable |
| **B-045a** | Junos anti-TOFU: `gate_ssh_sem_pin` + observe FP **sem** autenticar | B-045 · C2 residual | worker gates + piso devices |
| **H-F2-L1** | Assimetria DomainError `f2_fortios_write_ausente` (map vs create) | parecer H | contract/unit status alinhado |
| **Docs-E1b** | Atualizar matriz SDD § implementável (T1329/brief feitos; B-044 código feito); tip fila; nota stubs PENDING superseded | SDD | docs-only; sem Phase Spec Kit |

### NEXT (implementável depois do NOW, ou com risco/refactor maior)

| Item | Nota |
|------|------|
| **B-045b** | Extrair dataclass `Resultado*` comum — só se reduzir risco (não cosmética) |
| **B-045c** | Sessão/rollback/cleanup WRITE unificado — **não** misturar com validate RO; coordenar com H-F2-M1 |
| **H-F2-M2** | Pré-voo server-side persistido antes de criar sessão (além de flags do caller) |
| **B-043 / B-043b** | Copy SC-134 vs SC-134-R — **só** com aprovação PM (proposta) |
| **B-025…B-028 / B-030** | Pacote automação UX/TX — calendário produto, não bloqueia lab F2 |
| **E2** | Atualizar checklist `release-readiness-local` após lote NOW + gates | 

### EXTERNAL (humano / cofre / infra / equipamento / PM)

| Código / item | Owner | Critério de desbloqueio |
|---------------|-------|-------------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | Operador lab / UI OpenBao `.82` | Cofre HTTP 200 na versão do alias RO + validate RO `success` |
| `PENDING_SOD_EXECUTOR` | Admin plataforma | 3º executor ≠ solicitante/aprovador + §6 formulário |
| Janela SC-FTG-W | Solicitante/aprovador | `janela_aberta_agora=sim` no pré-voo |
| **T1422** republicar `content_hash` PG | `admin_plataforma` / catálogo lab | Nova versão (não sobrescrever); alinhamento sem `awx_drift` |
| **T1407** SC-FTG-W 3+1 live | Pós pré-reqs | Pré-voo PASS → create→RO present→rollback→absent |
| **B-037-E3** `PENDING_OFFLINE` | Operador bancada RouterOS | Prova remoção WRITE **no equipamento** |
| `PENDING_OPERATOR_TTY` | Operador | Reset senha admin interativo |
| B-038-CML-WRITE unbound | PM | Decisão retenção/reuso alias WRITE CML |
| `GO_REAL_SESSION` Forti | Operação | Todos os EXTERNAL Forti acima verdes |

### RESEARCH (não vira Spec Phase)

| Tema | Pergunta |
|------|----------|
| Novo candidato L2 CML | Além de `iosxe-l2-cand-lab` — feature set + RO capable? |
| Métricas produto F2 | SC-002 / alertas para códigos `PENDING_*` vs telemetria só engenharia? |
| B-045b ROI | Quatro `Resultado*` — extrair tipo comum vale o risco de regressão? |

---

## 3. SDD vs tip (deltas pós matriz v1)

| Item na matriz v1 “implementável” | Estado 2026-09-25 pós A–D |
|-----------------------------------|---------------------------|
| T1329 PRODUCT-BRIEF 0046 | **DONE** (`30618ed`) |
| §4 PRODUCT-BRIEF 0047 | **DONE** (`dd5e4eb`) |
| B-044 SC-134 `device_id` | **DONE** código; residual **B-044-F2** → NOW |
| T1421 AWX rebuild | **DONE** |
| T1407 / T1422 | **EXTERNAL** (abertos honestos em `tasks.md`) |

Specs 0045/0046: **converged** (tasks `[x]`).  
0047: **converged** em código/sim; live EXTERNAL — **sem** Phase Convergence artificial.

---

## 4. Próximas iniciativas NOW (ordem sugerida, agentes)

1. **C3** — fechar observabilidade audit WRITE (teste untracked paralelo + evidência).  
2. **B-044-F2** + **H-F2-M1** — endurecimento sessão F2 (device_id + bind trap) **antes** de qualquer live.  
3. **D3** — UX códigos PRECHECK_*.  
4. **B-045a** — Junos anti-TOFU (worker).  
5. **H-F2-L1** + **Docs-E1b** — polish baixo risco.

**Proibido nesta fila NOW:** mutação `.86`, reseed via chat, inventar inventário CML/Forti, Phase Spec Kit cosmética, merge/push, declarar campanha encerrada.

---

## 5. Confirmações

- [x] Sem inventar requisito / inventário / VDOM  
- [x] Sem Phase Spec Kit artificial  
- [x] Campanha **não** encerrada (EXTERNAL ≠ DONE)  
- [x] Sem segredo / FP completo / IP bancada / `.env` neste stub  
- [x] PRD não alterado  
- [x] T1407 / T1422 permanecem `[ ]` honestos  
