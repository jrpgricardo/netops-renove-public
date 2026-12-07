# Tasks — Lab FortiOS leitura (0047)

**Spec**: `spec.md` · **Plan**: `plan.md` · **Gerado**: 2026-09-20  
**Numeração**: **T1330–T1359** (faixa F1-Forti)  
**Gate**: **SC-FTG-R** · **Status W0**: especificação formal  
**Convenção**: `[P]` planejamento · `[I]` implementação · `[V]` validação · `[D]` docs/evidência

> Sessão RO lab **bloqueada até alias** OpenBao (`fortigate-lab-ro`). Não marcar SC-FTG-R
> `pass` sem evidência sanitizada pós-auth. I/O autenticado **serializado** vs **0046**.
> Código pode avançar em paralelo com 0046. **F2 fora.** **B-037-E3** **PENDING_OFFLINE** (2026-09-21).

---

## W0-Ftg — Especificação formal (este pacote)

- [x] T1330 [P] Branch `feature/f1-cml-forti-specs` (compartilhada com 0046)
- [x] T1331 [P] `PRODUCT-BRIEF.md` — status especificação formal; RO bloqueada até alias
- [x] T1332 [P] `spec.md` — US-F1…F4, SC-FTG-R-*, appliance ≠ CML/IOS-XE
- [x] T1333 [P] `plan.md` — fases 0–4; paralelismo código vs I/O serializado
- [x] T1334 [P] Contratos: `contracts/permission-matrix.md` + `contracts/api-devices-inc2-forti-delta.md`
- [x] T1335 [P] Checklists: `requirements.md`, `quality.md`, `sc-ftg-r-leitura.md`
- [x] T1336 [D] Runbook `docs/runbooks/sc-ftg-r-leitura.md`
- [x] T1337 [D] Evidência stub `sc-ftg-r-leitura-PENDING.md` — permanece `PENDING_AUTH`
- [x] T1338 [D] Backlog/roadmap B-038 alinhado (com T1308)

---

## W1-Ftg — Cadastro e credencial RO (após D-F-02 + alias)

- [x] T1340 [I] Cadastro device Forti lab (`fortinet`/`fortios`) — `fortigate-lab-ro` · SC-FTG-R PASS (`b038-f1-forti-20260921.md`) (`done` 2026-09-21)
- [x] T1341 [I] Alias OpenBao `fortigate-lab-ro` (`api_token` RO) — metadata ativa na sessão F1 (`b038-f1-forti-20260921.md`) (`done` 2026-09-21)
- [x] T1342 [D] D-F-04 na sessão — `vm_netops=lab-a` (.82); nunca `.86` (`b038-f1-forti-20260921.md`) (`done` 2026-09-21)
- [x] T1343 [D] Allowlist temporária instalação documentada + removida ao fim (`b038-f1-forti-20260921.md` · `f1-cleanup-pos-sessoes-20260921.md`) (`done` 2026-09-21)

---

## W2-Ftg — Identidade, validate, discovery

- [x] T1350 [V] `host_identity.confirm` TLS — sem TOFU · re-pin lab 2026-09-25 `expected_certificate_rotation` · digest `340cd5e8…938e` · evidência `f2-fortigate-tls-repin-20260925.md` (`done` 2026-09-25)
- [x] T1351 [V] Validate → `validate_success` (monitor/system/status) — SC-FTG-R PASS (`b038-f1-forti-20260921.md`) (`done` 2026-09-21)
- [x] T1352 [V] Discovery sanitizada — parcial honesta (`partial=true`); sem token/dump (`done` 2026-09-21)
- [x] T1353 [D] Evidência `b038-f1-forti-20260921.md` + stub PENDING superseded (`done` 2026-09-21)
- [x] T1354 [V] `cleanup_confirmed` + `mutation_observed=não` (`b038-f1-forti-20260921.md` · `f1-fechamento-sessoes-ro-20260921.md`) (`done` 2026-09-21)
- [x] T1355 [V] Abort path documentado — SSH `ubuntu@` / WRITE no alias RO · runbooks + evidência appliance (`done` 2026-09-21)

---

## W3-Ftg — Gates de engenharia (código — paralelo OK com 0046)

- [x] T1356 [V] typecheck/lint/unit fatia — F1 fechamento (`f1-fechamento-sessoes-ro-20260921.md`) (`done` 2026-09-21)
- [x] T1357 [V] Isolamento / coverage fatia — `coverage:gate` `.80` F1 (`f1-coverage-gate-pos-integracao-20260921.md`) (`done` 2026-09-21)
- [x] T1358 [V] `gitleaks` na entrega da fatia — F1 fechamento (`done` 2026-09-21)
- [x] T1359 [D] Evidência + status PRODUCT-BRIEF SC-FTG-R PASS (2026-09-21); §4 do brief ainda residual stale (ver matriz) (`done` 2026-09-21)

---

## Explicitamente fora das tasks (F1)

- WRITE policy/interface/CMDB / SC-119 / AWX execute mutador
- SC-134 / SC-134-R; SC-CML-R (0046)
- Inventar VDOM/licença/inventário Forti
- OpenBao/Compose/Git na `.86`; SSH `ubuntu@`
- Auto-apply nftables; produção; merge/push
- B-037-E3 (offline WRITE RouterOS — **PENDING_OFFLINE** 2026-09-21)

---

## Phase 4: Convergence — prep F2 Forti (`SC-FTG-W`) 2026-09-24

> Spec 0047 permanece **F1-only**. Prep F2 = docs + interfaces fail-closed.
> **Sem** mutação appliance · **sem** sessão F2 real · **sem** allowlist live · **sem** criar segredo WRITE.
> Operação tipada: **`address_object`** (FR address-object) · veredito: **`PENDING_WRITE_CREDENTIAL`**.
> FR prep: `docs/reports/2026-09-24-f2-fortigate-prep-spec.md`.  
> FR operação: `docs/reports/2026-09-24-f2-fortigate-address-object-spec.md`.

- [x] T1400 [D] FR + gate **`SC-FTG-W`** + pré-conds (F1 PASS, HI, WRITE separado, sessão, allowlist, SoD, pré/pós/rollback) — sem inventar VDOM/policy (`done` 2026-09-24)
- [x] T1401 [D] Checklist prep `docs/runbooks/sc-ftg-w-f2-prep-checklist.md` + template evidência (`done` 2026-09-24)
- [x] T1402 [I] Módulo fail-closed `f2-fortios-prep.ts` + UX `f2-fortios-readiness` (operação Unknown → PENDING_OPERATION_DEFINITION) (`done` 2026-09-24)
- [x] T1403 [P] Definir operação F2 tipada lab — **`address_object`** (create → RO present → rollback delete → RO absent; sem attach policy/NAT/rota/intf/VDOM/user/cert; `lab_class=lab_fortios_address_object`) (`done` 2026-09-24 · Agente A)
- [x] T1404 [I] Alias metadata `fortigate-lab-write` via UI/humano — **ativa** · vault_version presente · devices **0** (WRITE não vinculada) (`done` 2026-09-25)
- [x] T1405 [I] Sessão server-side `automation_f2_fortios_write_session` + rotas + guards execute/rollback — modelo pronto; create exige WRITE + `backup_ref`; sessões ativas **0** neste ciclo de homologação (`done` 2026-09-25 · Agente B/D)
- [x] T1406 [I/V] Playbook HW + rollback HW + hashes + catálogo DB + binding + AWX `.81` — ida `80c43bfa…` · rb `82ed9d79…` · `ehPlaybookHwF2FortiosHomologado=true` · binding `lab_fortios_address_object` · evidência `f2-fortigate-hw-homologation-20260925.md` · **GO_REAL_SESSION** (sem sessão/I/O `.86`) (`done` 2026-09-25)
- [ ] T1407 [V] Execução F2 Forti 3+1 address_object — pré-voo 2026-09-25T07:56Z **PENDING_RO_CREDENTIAL_RESEED** (+ `PENDING_SOD_EXECUTOR`); TLS OK; HW/AWX OK; sessão **não** iniciada (`f2-fortigate-sc-ftg-w-preflight-20260925.md`)

---

## Phase 5: Catálogo simulador `lab_fortios_address_object` (pós T1403)

> Homologar binding/sim **antes** de playbook HW appliance.  
> **Não** reutilizar `simulador_fortios_policy` / `lab_fortios_fw_policy` para esta operação.  
> **Sem** attach a policy/NAT/rota. **Sem** I/O `.86` nestas tasks de catálogo.

- [x] T1408 [P] Entrada de catálogo / inventário **`lab_fortios_address_object`** (par `(fortios, address_object)`; ≠ policy sim) — schema de parâmetros (`done` 2026-09-25)
- [x] T1409 [P] Pré-check tipado `validateF2FortiosAddressParams` (name `netops-lab-*`, subnet|ip; vdom/policy/NAT bloqueados) (`done` 2026-09-25)
- [x] T1410 [I] Playbook simulador **create** address object + inventário host group `lab_fortios_address_object` (`done` 2026-09-25 · Agente C)
- [x] T1411 [I] Playbook simulador **rollback delete** ownership `netops-f2:<correlation>` + CONTENT_HASHES (`done` 2026-09-25)
- [x] T1412 [V] Gates unit/hash sim: create/ownership/pós-check/rollback; HTTP sim only (`done` 2026-09-25)
- [x] T1413 [D] Slugs HW futuros `lab-fortios-address-object-hw*` separados do sim; `ehPlaybookHwF2FortiosHomologado=false` (`done` 2026-09-25)

---

## Phase 6: Convergence — F2 Address Object DEV_READY (2026-09-25)

> Veredito: **DEV_READY_PENDING_LIVE_PREREQUISITES**.  
> Sessão live / allowlist / launch `.86` **bloqueados**. Sem fase artificial: só gaps reais.

### Concluído (código / sim)

- [x] T1414 [I] Pré-requisitos live + máquina de estados (`f2-fortios-live-prerequisites.ts`) + códigos factuais (`done` 2026-09-25)
- [x] T1415 [I] UX painel: bloqueio live, dev/sim verde, passos humanos (`done` 2026-09-25)
- [x] T1416 [V] Simulador address: cenários create/conflict/401/403/5xx/rollback partial + pytest (`done` 2026-09-25)
- [x] T1417 [I] Correção Jinja subnet playbooks sim+HW + hashes `b82039c0…` / `75990095…` (`done` 2026-09-25)
- [x] T1418 [V] Create/idempotente/rollback AWX contra **simulador** `.81` (`done` 2026-09-25)
- [x] T1419 [V] Negativos segurança (bypass transição / escopo / sem segredo no painel) (`done` 2026-09-25)
- [x] T1420 [D] Evidência `f2-fortigate-address-object-dev-readiness-20260925.md` (`done` 2026-09-25)

### Restante (operacional / live — não inventar atalho)

- [x] T1421 [I] Rebuild imagem AWX lab `.81` com YAMLs address_object corrigidos — hashes no container `b82039c0…` / `75990095…` · evidência `f2-fortigate-awx-rebuild-playbooks-20260925.md` (`done` 2026-09-25)
- [x] T1422 [I] Republicar `content_hash` sim+HW no catálogo (nova versão; não sobrescrever) — **DONE** 2026-09-25 · HW ida v2 ativa `75990095…` (v1 `80c43bfa…` inativa) · sim+rb tip · evidência `f2-t1422-catalog-republish-20260925.md` · commit `b677f24` · sem I/O `.86`
- [ ] T1407 [V] Execução F2 Forti 3+1 — ainda `PENDING_RO_CREDENTIAL_RESEED` + `PENDING_SOD_EXECUTOR` + janela; sem mutação `.86` até GO
