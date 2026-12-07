# Matriz SDD — reconciliação campanha (2026-09-25)

**Agente**: A (SDD / Spec Kit) · **Worktree original**: `/opt/netops/worktrees/wt-camp-a-sdd`  
**Branch histórica**: `feature/sdd-spec-reconciliation` · **Tip corrente (Agente E)**: `f3da8bb` (`lab-a` / `.82`) · tip E prévio `3310917` · Docs-E1b histórico `d59e400`  
**Escopo**: `.specify/` · specs **0045 / 0046 / 0047** · `docs/product/PRD-NetOps-MVP.md` · `docs/adr/` · evidências `docs/ops/evidence/`  
**Regras**: só fatos (código + evidência); sem inventar requisito; sem mutação live Forti/CML; sem prune/`down -v`; **sem** Phase Spec Kit artificial.

**Veredito campanha:** `CAMPANHA_CONTINUA` · `CHECKPOINT_AGUARDANDO_EXTERNO` · `LOCAL_DEV_READY_EXTERNAL_PENDENCIES` · EXTERNAL ≠ encerramento.  
**Matriz tip:** `docs/ops/evidence/campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md`

---

## 1. Inventário de artefatos

| Família | Caminho | Estado factual |
|---------|---------|----------------|
| Spec Kit | `.specify/` (memory, templates, scripts, workflows) | Presente |
| Constitution | `.specify/memory/constitution.md` | Governo permanente |
| PRD | `docs/product/PRD-NetOps-MVP.md` | Referência estratégica (não alterado nesta campanha) |
| ADRs | `docs/adr/` (0001–0039+) | Inclui lab RouterOS / AWX / allowlist / Forti prep |
| 0045 RouterOS | `specs/0045-piloto-lab-routeros-vlan/` | Tasks **todas** `[x]` · B-037 plataforma feito · E3 offline residual |
| 0046 CML/IOS-XE | `specs/0046-lab-cml-iosxe-leitura/` | F1+F2 L2 candidato **feitos**; T1329 PRODUCT-BRIEF **DONE** |
| 0047 FortiOS | `specs/0047-lab-fortios-leitura/` | F1 SC-FTG-R **feito**; F2 `address_object` DEV_READY; live **EXTERNAL** |
| Pacote F1 comum | `specs/f1-lab-readiness-common/` | Gates/estados/evidência model |

---

## 2. Matriz por classe

### 2.1 Concluído (evidência ou tasks `[x]` alinhadas)

| Item | Spec / gate | Evidência / código |
|------|-------------|-------------------|
| Piloto RouterOS VLAN (plataforma) | 0045 · B-037 | `piloto-routeros-encerramento-20260920.md` · tasks 0045 100% `[x]` |
| SC-CML-R controller | 0046 | `b038-f1-cml-20260921.md` |
| SC-CML-IOSXE-R nó | 0046 | `b038-f1-cml-iosxe-20260922.md` · Day-0 + allowlist cleanup |
| SC-CML-IOSXE-W L2 candidato | 0046 | `f2-cml-iosxe-l2-vlan-t1391-20260923.md` · release `f2-cml-iosxe-l2-release-20260924.md` |
| SC-FTG-R Forti RO | 0047 | `b038-f1-forti-20260921.md` · fechamento `f1-fechamento-sessoes-ro-20260921.md` |
| Prep/código F2 Forti address_object | 0047 T1400–T1420 | `f2-fortios-*.ts` · playbooks sim/HW · `f2-fortigate-address-object-dev-readiness-20260925.md` |
| WRITE alias Forti metadata | T1404 | `f2-fortigate-write-credential-registration-20260925.md` |
| HW Forti homologado (sem sessão live) | T1406 | `f2-fortigate-hw-homologation-20260925.md` |
| TLS re-pin Forti lab | T1350 | `f2-fortigate-tls-repin-20260925.md` |
| T1329 PRODUCT-BRIEF 0046 | 0046 docs | `30618ed` · tasks `[x]` |
| §4 PRODUCT-BRIEF 0047 | 0047 docs | `dd5e4eb` |
| B-044 SC-134 `device_id` fail-closed | backlog B-044 | `b044-sc134-device-id-fail-closed-20260925.md` · `1feb2d9` |
| B-044-F2 F2 CML+Forti `device_id` | residual B-044 | `b044-f2-device-id-fail-closed-20260925.md` · `d2b376d` |
| T1421 rebuild AWX address_object | 0047 T1421 | `f2-fortigate-awx-rebuild-playbooks-20260925.md` · tasks `[x]` |
| B-045a junos anti-TOFU | B-045 | `8afd791` · paridade IOS-XE/C2 |
| H-F2-M1 bind WRITE Forti trap/finally | parecer H | `f6ef73f` |
| C3 observabilidade WRITE audit | Constitution VI | `c3-observabilidade-write-session-20260925.md` · `c9578a6` / `2906072` |
| D2 AWX repro tip+`.81` | 0047 / T1422 prep | `f2-awx-repro-t1422-d2-20260925.md` · **SUPERSEDED** por T1422 **DONE** |
| **T1422** catálogo PG | 0047 T1422 | `f2-t1422-catalog-republish-20260925.md` · `b677f24`/`ff0eee6` · HW v2 `75990095…` · **DONE** |
| Agente B/C/D SC-FTG-W | 0047 fail-closed/sim/UX | `f3da8bb` · `2a1d104` · `bf6b11d` · **DONE** |
| D3 UX PRECHECK_* Forti | 0047 | `936ce79` |
| D1 Forti sim avançada | 0047 | `df6b220` |
| C1 / C2 migrations + semântica | campanha | `29c5c8f` · `0b487e9` |
| A1–A3 / A2 E2E+UX | campanha | full Playwright `.81` 31/11 skip · `0c8eab8` · `eca709b` |
| E1 reconciliação SDD/fila | docs | `campanha-sdd-reconcile-20260925.md` · `28f5b45` |
| Docs-E1b matriz tip corrente | docs | este ficheiro + `docs-e1b-sdd-matrix-20260925.md` |
| Parecer segurança final | H | `campanha-security-parecer-final-20260925.md` |

### 2.2 Implementável pendente (código/docs — sem humano externo)

| Item | Onde | Nota factual |
|------|------|--------------|
| — | — | **Vazio** no tip `f3da8bb` (Agente E). Ver `campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md` |

> **Superseded (v1 → Docs-E1b → Agente E):** T1329 · PRODUCT-BRIEF 0047 §4 · B-044 · B-044-F2 · B-045a · H-F2-M1 · H-F2-L1 · C3 · D2 · D3 — movidos para §2.1 / DONE.

### 2.3 Bloqueado externo (humano / infra / bancada)

| Código | Owner | Evidência | Próximo passo mínimo | Critério de desbloqueio |
|--------|-------|-----------|----------------------|-------------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | Operador lab / UI OpenBao (`.82`) | `f2-fortigate-sc-ftg-w-preflight-20260925.md` | Reseed `fortigate-lab-ro` até cofre HTTP 200 na versão do alias (sem kv get no chat) | Metadata **e** valor operacional presentes; validate RO `success` |
| `PENDING_SOD_EXECUTOR` | Admin plataforma (humano) | mesmo pré-voo | Criar 3º usuário executor ≠ solicitante/aprovador; preencher §6 formulário | SoD `strict` com 3 atores distintos |
| Janela SC-FTG-W | Operador / aprovador | reassess `f2-fortigate-sc-ftg-w-reassess-window-20260925.md` | Manter/reabrir janela UTC no pré-voo (`WINDOW_OPEN` @12:00Z **não** basta) | Pré-voo com janela aberta **e** RO/SoD verdes |
| **T1407** SC-FTG-W 3+1 live | Após pré-reqs | pré-voo + tasks 0047 | Só após GO pré-voo — **sem** mutação até então | Pré-voo PASS → sessão → create→RO→rollback→absent |
| **B-037-E3** `PENDING_OFFLINE` | Operador bancada RouterOS | `b037-e3-revogacao-offline-write-20260920.md` | Remover/desativar conta WRITE **no equipamento** (offline) | Prova factual no device (não só revoke cofre) |
| `PENDING_OPERATOR_TTY` admin | Operador (TTY) | `f1-admin-password-rotation-20260921.md` | `./db/maintenance/reset_user_password.sh` em SSH interativo | Login admin com senha nova |
| CML WRITE unbound RETAIN | PM | release L2 | Decisão retenção/reuso `cml-iosxe-lab-write` | Decisão PM explícita (não auto-revoke) |
| `GO_REAL_SESSION` Forti | Operação | pré-voo + EXTERNAL acima | Todos EXTERNAL Forti verdes | Sessão live autorizada |

> **Superseded EXTERNAL → DONE:** T1421 rebuild AWX · **T1422** catálogo PG (`b677f24`/`ff0eee6`) — ver §2.1.

### 2.4 SDD vs código

| Spec / FR | Código observado | Veredito |
|-----------|------------------|----------|
| 0046 leitura CML/IOS-XE | `cml.py` · `iosxe.py` · readiness F1 | Alinhado F1 |
| 0046 F2 VLAN L2 | playbooks CML + feature-set guards + binding | Alinhado no candidato L2; IOL permanece unsupported |
| 0047 leitura Forti | `fortios.py` · F1 readiness | Alinhado F1 |
| 0047 F2 address_object | `f2-fortios-prep.ts` · live-prerequisites · write-session · playbooks · bind H-F2-M1 | Código DEV_READY; live externo |
| 0045 RouterOS | já em main tip histórico | Concluído plataforma |
| B-044 / B-044-F2 | create/match `device_id` UUID | Fail-closed SC-134 + F2 |

### 2.5 SDD vs spec (tasks / brief / stubs)

| Divergência | Antes | Depois Docs-E1b (`d59e400`) |
|-------------|-------|------------------------------|
| 0047 T1340–T1359 abertos | Tasks diziam “bloqueado: alias” | Marcados `[x]` com evidência F1 2026-09-21 |
| 0046 T1310–T1328 / T1360–T1362 / T1374–T1377 abertos | Texto antigo PENDING_INFRA / F2_ABORTED | Marcados `[x]` com evidências 2026-09-22…24 |
| T1329 / brief 0047 §4 | Stale residual v1 | **DONE** (`30618ed` · `dd5e4eb`) |
| T1421 | Aberto v1 | **DONE** (rebuild evidenciado) |
| T1407 / T1422 | Abertos (época E1b) | **T1422 DONE** · **T1407** permanece `[ ]` EXTERNAL |
| Stubs `sc-*-PENDING.md` | Já superseded no conteúdo | OK histórico; stub CML “nó não PASS” = **stale residual** vs `b038-f1-cml-iosxe` |
| H-F2-I1 IP literal em evidência | `10.0.2.82` no stub alias WRITE | Sanitizado → `lab-a` / `.82` |

### 2.6 Dívida técnica (factuais)

| Item | Severidade | Origem | Estado Docs-E1b |
|------|------------|--------|-----------------|
| B-044 / B-044-F2 `device_id` | médio → remediado | revisão F1 2026-09-21 | **DONE** código; coluna PG nullable = histórico (não bloqueante) |
| T1421 Jinja/hash AWX até rebuild | operacional | T1421 | **DONE** rebuild |
| T1422 hash PG legado | operacional | T1422 | **DONE** (`f2-t1422-catalog-republish-20260925.md`) |
| H-F2-L1 DomainError assimetria | baixo | parecer H | **DONE** (`h-f2-l1-domain-error-write-ausente-20260925.md`) |
| E2E `f1-readiness` flaky ambiental | baixo/amb. | ciclo F2 Forti | A3 full `.81` 31/11 skip PASS; residual ambiental documentado |

### 2.7 Docs stale (não inventar “fix” de requisito)

| Documento | Sintoma | Ação Docs-E1b |
|-----------|---------|---------------|
| `specs/0046-…/PRODUCT-BRIEF.md` | era “bloqueada até alias” | **DONE** T1329 |
| `specs/0047-…/PRODUCT-BRIEF.md` §4 | era alias ausente / PENDING_AUTH | **DONE** |
| `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` | linha “nó ainda não PASS” | Nota: superseded por `b038-f1-cml-iosxe-20260922.md` |
| Snapshot backlog “Lab RouterOS 2026-09-18” | Phase 6 WRITE “aberto” | Histórico; B-037 plataforma já fechou |
| Tabela pós-MVP B-037 “NÃO EXECUTAR” | Desatualizada vs encerramento 2026-09-20 | Ver secção B-037 atual |
| Matriz v1 §2.2 “implementável” | listava T1329/brief/B-044 | **Superseded** por §2.1 + §6 |

---

## 3. Converge conceitual (`/speckit.converge`)

| Feature | Findings acionáveis novos? | Outcome |
|---------|----------------------------|---------|
| 0045 | Não (tasks completas) | **converged** — sem Phase nova |
| 0046 | Não (T1329 DONE) | **converged** — sem Phase artificial |
| 0047 | Gap live = **T1407** EXTERNAL (T1422 **DONE**) | **converged** — sem Phase artificial |

Nenhuma `## Phase N: Convergence` append nesta campanha: gaps restantes são **EXTERNAL** / **BLOCKED** por EXTERNAL (T1407/live). NOW produto = vazio.

---

## 4. Resumo executivo (histórico Agente E · tip `3310917`)

| Classe | Contagem sintética |
|--------|-------------------|
| **DONE** | 0045/0046 · 0047 código/sim · lote A–E1c · H-F2-* · B-044* · B-045* · bind WRITE · coverage/E2E · reassess janela |
| **NOW** | **vazio** |
| **NEXT / NEXT-PM** | B-026 · B-028 · B-043/B-043b · B-030 |
| **EXTERNAL** | RO reseed · SoD · janela · **T1422** (época) · **T1407** · B-037-E3 · TTY · CML WRITE PM · `GO_REAL_SESSION` · B-025 |
| **BLOCKED** | Pré-check D · live mutador · T1407 — até EXTERNAL Forti |

**Tasks abertas então:** T1407 (×2) · T1422. **SUPERSEDED:** ver §7 (T1422 DONE; tip `f3da8bb`).

---

## 5. Addendum E1 (pós A–D contínuo — 2026-09-25) — histórico

**Stub:** `docs/ops/evidence/campanha-sdd-reconcile-20260925.md` · tip lido então `57a383a` · **sem** Phase Spec Kit nova · campanha **continua**.

| Item v1 “implementável” | Estado pós A–D (E1) |
|-------------------------|---------------------|
| T1329 PRODUCT-BRIEF 0046 | **DONE** (`30618ed`) |
| §4 PRODUCT-BRIEF 0047 | **DONE** (`dd5e4eb`) |
| B-044 SC-134 `device_id` | **DONE** código; residual F2 → NOW (`B-044-F2`) |
| T1421 AWX rebuild | **DONE** |
| T1407 / T1422 | **EXTERNAL** (época; T1422 **SUPERSEDED** → DONE no §7) |

**DONE contínuo (E1):** A1–A3 · A2 · B-044 · C1 · C2 · D1 · E1.  
**NOW na época E1:** C3 · D3 · H-F2-M1 · B-044-F2 · B-045a · H-F2-L1 · Docs-E1b.  
**EXTERNAL (época):** RO reseed · SoD · janela · T1422 · T1407 · B-037-E3 · TTY · CML WRITE PM · `GO_REAL_SESSION`.

---

## 6. Addendum Docs-E1b (tip `d59e400` — 2026-09-25)

**Fontes:** `campanha-sdd-reconcile-20260925.md` · este relatório · `2026-09-25-release-readiness-local.md` · `campanha-fila-continua-20260925.md` · `docs/backlog.md`.  
**Evidência:** `docs/ops/evidence/docs-e1b-sdd-matrix-20260925.md` · H-F2-I1 sanitização IP no stub alias WRITE.

| Item E1 “NOW” | Estado Docs-E1b |
|---------------|-----------------|
| C3 | **DONE** |
| D3 | **DONE** (`936ce79`) |
| H-F2-M1 | **DONE** (`f6ef73f`) |
| B-044-F2 | **DONE** (`d2b376d`) |
| B-045a | **DONE** (`8afd791`) |
| D2 | **DONE** código/ops tip+AWX; T1422 PG era **EXTERNAL** (época) |
| Docs-E1b | **DONE** (este addendum) |
| H-F2-L1 | **DONE** (posterior a Docs-E1b) |

**Fila NOW residual (tip `3310917`):** **vazio** — ver `campanha-sdd-reconcile-dev-20260925.md` (snapshot).  
**CAMPANHA_CONTINUA** · **sem push** · **sem** Phase Spec Kit.

---

## 7. Addendum Agente E tip `f3da8bb` (pós T1422 + B/C/D — 2026-09-25)

**Stub:** `docs/ops/evidence/campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md` · fila `campanha-fila-continua-20260925.md`.

| Classe | Estado tip `f3da8bb` |
|--------|----------------------|
| **DONE** | T1422 · Agente B `f3da8bb` · C `2a1d104` · D `bf6b11d` · lote anterior intacto |
| **NOW** | **vazio** (docs); hipóteses Integrator: coverage/E2E pós-B/C/D · residual cleanup audit D |
| **EXTERNAL** | RO · SoD · janela · **T1407** · B-037-E3 · TTY · CML WRITE PM · `GO_REAL_SESSION` · B-025 · B-045c DEFERRED |
| **SUPERSEDED** | T1422 EXTERNAL · matriz `3310917` “T1422 aberto” |
| **Task aberta honesta** | só **T1407** `[ ]` (×2 nas phases) |

**Não** fechar T1407 sem live · **não** fechar B-037-E3 · **sem** Phase Spec Kit · **CAMPANHA_CONTINUA**.
