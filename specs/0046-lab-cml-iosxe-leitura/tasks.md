# Tasks — Lab CML + IOS-XE leitura (0046)

**Spec**: `spec.md` · **Plan**: `plan.md` · **Gerado**: 2026-09-20  
**Numeração**: **T1300–T1329** (faixa F1-CML)  
**Gate**: **SC-CML-R** · **Status W0**: especificação formal  
**Convenção**: `[P]` planejamento · `[I]` implementação · `[V]` validação · `[D]` docs/evidência

> Sessão RO lab **bloqueada até alias** OpenBao. Não marcar SC-CML-R `pass` sem evidência
> sanitizada pós-auth. I/O autenticado **serializado** vs **0047** / SC-134 WRITE.
> Código pode avançar em paralelo com 0047. **F2 fora.** **B-037-E3** **PENDING_OFFLINE** (2026-09-21).

---

## W0-Cml — Especificação formal (este pacote)

- [x] T1300 [P] Branch `feature/f1-cml-forti-specs` a partir de `main@4bc762b`
- [x] T1301 [P] `PRODUCT-BRIEF.md` — status especificação formal; RO bloqueada até alias
- [x] T1302 [P] `spec.md` — US-C1…C4, SC-CML-R-*, in/out, distinção controller ≠ nó ≠ Forti
- [x] T1303 [P] `plan.md` — fases 0–4; paralelismo código vs I/O serializado
- [x] T1304 [P] Contratos: `contracts/permission-matrix.md` + `contracts/api-devices-inc2-cml-delta.md`
- [x] T1305 [P] Checklists: `requirements.md`, `quality.md`, `sc-cml-r-leitura.md`
- [x] T1306 [D] Runbook `docs/runbooks/sc-cml-r-leitura.md`
- [x] T1307 [D] Evidência stub `sc-cml-r-leitura-PENDING.md` — permanece `PENDING_AUTH`
- [x] T1308 [D] Backlog/roadmap B-038 — F1 CML∥Forti código; I/O serializado; F2 fora; B-037-E3 **PENDING_OFFLINE** (não bloqueia docs/código F1)
- [x] T1309 [P] Design técnico leitura futura nó IOS-XE no CML — reuso seguro `iosxe.py`, inventário dinâmico RO, F2/AWX-HW/VLAN fora (`docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md`)

---

## W1-Cml — Cadastro e credencial RO (após D-CML-02 + alias)

- [x] T1310 [I] Cadastro device nó IOS-XE lab (`cisco`/`ios-xe`) + tags/`cml_sub_alvo` — device `iosxe-ro-lab` · SC-CML-IOSXE-R PASS (`b038-f1-cml-iosxe-20260922.md`) (`done` 2026-09-22)
- [x] T1311 [I] Alias OpenBao `cml-iosxe-lab-ro` (`ssh_password`) — metadata PG `ativa` · `vault_version=3` (2026-09-22); valor só no cofre
- [x] T1312 [I] Alias lógico `cml-controller-ro` (JWT sessão) — usado na sessão controller `pass` (`b038-f1-cml-20260921.md`)
- [x] T1313 [D] Allowlist **PROPOSED** documentada (sem auto-apply) — `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md` + script dry-run
- [x] T1314 [P/I] Mapear inventário dinâmico RO → destino `ios-xe` — Day-0 + L3 dedicada + device `iosxe-ro-lab` (`b038-f1-cml-iosxe-20260922.md`); IP só off-git (`done` 2026-09-22)

---

## W2-Cml — Identidade, validate, discovery

- [x] T1320 [V] `host_identity.confirm` SSH (nó) — pin offline + confirm anti-TOFU · `b038-f1-cml-iosxe-20260922.md` (`done` 2026-09-22)
- [x] T1321 [V] Validate → `validate_success` (worker `iosxe.py` / `show version`) — SC-CML-IOSXE-R PASS (`done` 2026-09-22)
- [x] T1322 [V] Discovery sanitizada — `partial=false`; hostname/model/uptime null documentados (`done` 2026-09-22)
- [x] T1323 [V] Controller-only: validate/discovery JWT RO sem mutação — SC-CML-R controller PASS (`b038-f1-cml-20260921.md`) (`done` 2026-09-21)
- [x] T1324 [D] Evidência `b038-f1-cml-20260921.md` + stub PENDING superseded (`done` 2026-09-21)
- [x] T1325 [V] `cleanup_confirmed` + `mutation_observed=não` — allowlist RO removida (`b038-f1-cml-iosxe-20260922.md`) (`done` 2026-09-22)

---

## W3-Cml — Gates de engenharia (código — paralelo OK com 0047)

- [x] T1326 [V] `pnpm --filter web` typecheck/lint/unit fatia — F1 ciclo + release L2 (`f1-fechamento-sessoes-ro-20260921.md` · `f2-cml-iosxe-l2-release-20260924.md`) (`done`)
- [x] T1327 [V] Isolamento org A/B / coverage fatia device — `coverage:gate` `.80` F1 (`f1-coverage-gate-pos-integracao-20260921.md` · release L2) (`done`)
- [x] T1328 [V] `gitleaks` na entrega da fatia — F1/fechamento/release (`done`)
- [x] T1329 [D] Atualizar PRODUCT-BRIEF após sessão RO real — alinhado a evidências PASS F1 + F2 L2 cand · `iosxe-ro` permanece F2_UNSUPPORTED_ON_IOL (`done` 2026-09-25)

---

## Explicitamente fora das tasks

- WRITE CML / start-stop nós / F2 / SC-119 / AWX execute / AWX hardware
- Playbooks `lab_iosxe_vlan.yml` / `rollback_iosxe_vlan.yml` e simulador HTTP VLAN como caminho SC-CML-R
- Connector write IOS-XE; VLAN real em nó CML
- SC-134 / SC-134-R RouterOS; SC-FTG-R Forti (0047)
- Inventar licença/topologia/labs/nós CML
- Auto-apply nftables; produção; merge/push
- B-037-E3 (remoção offline WRITE RouterOS — **PENDING_OFFLINE** 2026-09-21; stub `b037-e3-revogacao-offline-write-20260920.md`)
- Inventário AWX dinâmico para launch (≠ inventário dinâmico RO NetOps do design T1309)

## Phase 4: Convergence (2026-09-22 · rede gestão dedicada)

> Gerado por `/speckit.converge` no ciclo Day-0 dedicada / SC-CML-IOSXE-R.
> Código RO/fail-closed do nó permanece OK; gap restante é **infra lab** + sessão live.
> Veredito Agente A: `PENDING_INFRA_ACCESS` — `docs/ops/evidence/cml-iosxe-mgmt-network-agente-a-20260922.md`.

- [x] T1360 [D/I] Infra lab dedicada — bridge/EC ≠ System Bridge/LAN + NIC `.82` L2 · `SAFE_TO_IMPLEMENT` (`b038-f1-cml-iosxe-20260922.md`) (`done` 2026-09-22)
- [x] T1361 [I] Day-0 mínimo Eth0/0 + CIDR gestão dedicada — evidência SC-CML-IOSXE-R (`done` 2026-09-22)
- [x] T1362 [V] Allowlist temp `netops-cml-iosxe-r:*` apply+trap+remove — `cleanup_confirmed` (`b038-f1-cml-iosxe-20260922.md`) (`done` 2026-09-22)
- [x] T1363 [V] SC-CML-IOSXE-R live: device `cisco`/`ios-xe` + pin SSH + validate + discovery `show version` + evidência `b038-f1-cml-iosxe-20260922.md` PASS — **sem F2** — per T1310–T1325 (`done` 2026-09-22)
- [x] T1364 [D] Reconciliar enunciados T1311 (alias metadata presente) e T1314 (`PENDING_INFRA_ACCESS` sucede `PENDING_NETWORK_PLAN`) — per Agente E B3/M1 (`done` 2026-09-22)

## Phase 5: F2 prep — governança IOS-XE VLAN (2026-09-22 · docs-only)

> **Não** autoriza I/O escrita. Gate **`SC-CML-IOSXE-W`** ≠ **SC-CML-IOSXE-R**. Spec 0046 permanece F1;
> FRs F2: `docs/reports/2026-09-22-f2-cml-iosxe-vlan-spec.md`.

- [x] T1370 [D] Gate ID **`SC-CML-IOSXE-W`** + checklist operacional F2 VLAN — `docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md` (`done` Agent A)
- [x] T1371 [D] Template evidência sanitizada F2 — `docs/ops/evidence/f2-cml-iosxe-vlan-TEMPLATE.md` (`done` Agent A)
- [x] T1372 [D] FR faixa VLAN **3100–3110** · `lab_cml_iosxe_vlan` · `sod_policy=strict` · D-CML-06 — relatório FR (`done` Agent A)
- [x] T1373 [I] Alias **`cml-iosxe-lab-write`** + binding device — aliases RO/WRITE ativas; binding temporário testado e restaurado a RO (`done` 2026-09-22)
- [x] T1374 [I/V] Catálogo/playbook **HW** + pré-check 3100–3110 — satisfeito no candidato L2 (`iosxe-l2-cand-lab`); IOL `iosxe-ro` permanece unsupported (`f2-cml-iosxe-l2-release-20260924.md`) (`done` 2026-09-23/24)
- [x] T1375 [V] SC-CML-IOSXE-W live 3+1 — **F2_PASS** no candidato L2 (T1391) · release T1393 (`done` 2026-09-23/24)

## Phase 6: Convergence — compatibilidade feature set IOL-XE (2026-09-22)

> Gap factual (não artificial): `iosxe-ro` / IOL-XE sem CLI VLAN L2. Contrato VLAN preservado.
> Evidências: `docs/ops/evidence/f2-cml-iosxe-feature-set-20260922.md`, `f2-cml-iosxe-compatibility-decision-20260922.md`.

- [x] T1376 [I] Guarda fail-closed `feature_set_nao_suporta_operacao` + tags `feature_set:iol-xe` / `cml_iosxe_vlan_l2_unsupported` / `cml_iosxe_vlan_l2_capable` — `lib/automacao/cml-iosxe-feature-set.ts` + precheck HW (`done` 2026-09-22)
- [x] T1377 [V] Homologar F2 VLAN em nó switching + tag capable — path `.81` OK (T1388) · **F2_PASS** T1391 · release `f2-cml-iosxe-l2-release-20260924.md` (IOL supersedido pelo caminho L2) (`done` 2026-09-23/24)

## Phase 7: Convergence — candidato L2 CML (2026-09-22)

> Inventário: imagem `ioll2-xe` presente; Cat9000v **sem** imagem; licença Personal EVAL **max 1/in_use 1**; IP 2º host na L2 dedicada **não** alocado.
> Evidências: `cml-iosxe-l2-image-inventory-20260922.md`, `cml-iosxe-l2-candidate-readiness-20260922.md`.
> Veredito ciclo: **PENDING_CML_IMAGE_CAPABILITY** (+ PENDING_NETWORK_ALLOCATION).
> **Atualização 2026-09-23:** candidato RO comprovado — ver Phase 9.

- [x] T1378 [D] Inventário RO imagens/node_defs + licença — `docs/ops/evidence/cml-iosxe-l2-image-inventory-20260922.md` (`done` 2026-09-22)
- [x] T1379 [I/V] Desbloquear capacidade runtime (licença >1 nó **ou** decisão PM explícita sobre slot) + alocar IP gestão documentado ≠ `.2`/`.10` na L2 `172.20.85.0/24` (`done` 2026-09-23 — operador SAFE_TO_PROVISION + IP .11; start candidato OK preservando iosxe-ro)
- [x] T1380 [V] Lab separado + nó `ioll2-xe` ou Cat9000v + prova RO L2 + tag `cml_iosxe_vlan_l2_capable` — pré-requisito T1377; **sem** alterar `netops-iosxe-ro` (`done` 2026-09-23 — `cml-iosxe-l2-candidate-ro-20260923.md`)

## Phase 8: Convergence — desbloqueio planejado L2 (2026-09-22)

> Sem mutação CML. Decisão: ampliar capacidade → IP → `ioll2-xe` → prova RO → tag capable → F2.
> Evidência: `docs/ops/evidence/cml-iosxe-l2-unlock-decision-20260922.md` · runbook alocação IP.

- [x] T1381 [D] Matriz decisão + critérios `SAFE_TO_PROVISION` / `SAFE_TO_TAG_CAPABLE` — `cml-iosxe-l2-unlock-decision-20260922.md` (`done` 2026-09-22)
- [x] T1382 [D] Checklist alocação IP candidato — `docs/runbooks/cml-iosxe-l2-candidate-mgmt-allocation.md` (`done` 2026-09-22)
- [x] T1383 [P] PM: ampliar capacidade CML (slot) preservando `iosxe-ro` (`done` 2026-09-23 — veredito infra SAFE_TO_PROVISION; start candidato factual)
- [x] T1384 [P] PM: preencher IP gestão no checklist de alocação (`done` 2026-09-22/23 — off-git `.11`)

## Phase 9: Convergence — SC-CML-L2-CANDIDATE-RO (2026-09-23)

> Lab `netops-iosxe-l2-cand` · device `iosxe-l2-cand-lab` · `L2_CAPABLE_PROVEN` · tag capable.
> Evidências: `cml-iosxe-l2-candidate-ro-20260923.md` · `f2-cml-iosxe-l2-vlan-20260923.md` (`F2_ABORTED`).

- [x] T1385 [V] Provisionar lab isolado ioll2-xe + Day-0 + SSH RO + HI + validate/discovery (`done` 2026-09-23)
- [x] T1386 [V] Prova CLI `show vlan` / `show vlan id` + tag `cml_iosxe_vlan_l2_capable` (`done` 2026-09-23)
- [x] T1387 [V] Preparar/executar F2 VLAN no candidato (WRITE/AWX) — prep+launch 2026-09-23 **`F2_ABORTED`** (sem L3); superseded por T1388–T1391

## Phase 10: Convergence — path AWX `.81` → L2 mgmt candidato (2026-09-23)

> Lacuna factual pós-`F2_ABORTED`: plataforma/WRITE/sessão/allowlist OK; **sem** L3 `.81`→candidato.
> Evidência: `docs/ops/evidence/f2-cml-iosxe-l2-vlan-20260923.md`. **Não** alterar Day-0/bridge85/IP nó neste item.

- [x] T1388 [P/I] Homologar path L3 `.81` → L2 mgmt candidato — **PATH_AWX_TO_CML_READY** · TCP/22 host+container PASS (`done` 2026-09-23)
- [x] T1389 [V] Retomar F2 com path pronto — superseded por T1390 (`done` 2026-09-23)
- [x] T1390 [V] F2 com playbooks `ssh -tt` — **2026-09-23 `F2_ABORTED`**: ida AWX+RO **PASS**; rollback AWX **FAIL** rc=2 com RO final **ABSENT**; evidência `f2-cml-iosxe-l2-vlan-t1390-20260923.md`

## Phase 11: Convergence — rollback AWX rc vs RO (2026-09-23)

> T1390: ida verde; rollback AWX rc=2 com RO final ABSENT. Sem retry no T1390.
> Evidência: `f2-cml-iosxe-l2-vlan-t1390-20260923.md`.

- [x] T1391 [I/V] Ajustar `failed_when` (convergência = pós-check; não só rc `ssh -tt`) + ciclo curto ida/rollback → **2026-09-23 `F2_PASS`**: evidência `f2-cml-iosxe-l2-vlan-t1391-20260923.md`

## Phase 12: Convergence — pós-F2_PASS T1391 (2026-09-23)

> Ciclo T1391 **`F2_PASS`**. Residual: warning Ansible `name` reservado.

- [x] T1392 [I] Renomear parâmetro CML `name` → `vlan_name` (precheck/intent/execute sanitize/playbook) — **2026-09-24** · hash ida `f5473f4b…` · sem job F2 mutador · release `f2-cml-iosxe-l2-release-20260924.md`

## Phase 13: Convergence — fechamento release F2 CML L2 (2026-09-24)

> F2 CML **concluída** apenas para `iosxe-l2-cand-lab` (`SC-CML-IOSXE-W`). `iosxe-ro-lab` permanece `cml_iosxe_vlan_l2_unsupported` / F2_UNSUPPORTED_ON_IOL. Forti F2 **não** iniciada.

- [x] T1393 [D/V] Release note + evidência sanitizada + gates fechamento — `docs/ops/evidence/f2-cml-iosxe-l2-release-20260924.md`
