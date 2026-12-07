# Tasks — Piloto lab RouterOS VLAN (0045)

**Spec**: `spec.md` · **Plan**: `plan.md` · **Gerado**: 2026-09-15 · **Atualizado**: 2026-09-18
**Numeração**: T1201+ (faixa RosVlan). **D-7-* e ADRs 0037/0038/0039 aprovados.**
W0–W3 **concluídos**. **W4-A**: T1240 (E2E simulador) **feito**.
**W4-B**: Fase B leitura RB5009 — **planejamento em curso** (`fase-b-leitura-rb5009.md`).
**W4-C**: escrita HW (**T1261**) **executável sob Autonomia de Laboratório** (RB5009 lab +
guardas técnicos). D-C-01/02/03/04/06/07 **autorizados no lab** pela política (`CLAUDE.md`).
**T1265**: código feito; **T1271**: YAML+hashes no git (homologar catálogo antes do launch).

Convenção: `[P]` planejamento · `[I]` implementação · `[V]` validação · `[D]` docs/evidência

---

## W0-RosVlan — Planejamento (este pacote)

- [x] T1201 [P] Branch `feature/routeros-vlan-lab` a partir de `v6-awx-lab-execucao-governada`
- [x] T1202 [P] `spec.md` / `research.md` / `plan.md` / `data-model.md`
- [x] T1203 [P] ADRs 0037 e 0038 (**✅ Aprovados** PM Ricardo, 2026-09-15)
- [x] T1204 [P] Contratos: matriz + delta API
- [x] T1205 [P] Checklists + `tasks.md` + `quickstart.md` + `test-plan.md` + contrato técnico
- [x] T1206 [P] **PM responde D-7-01…12** (2026-09-15)
- [x] T1207 [P] Spec/plan → aprovado para implementação (código W1+ em wave explícita)

---

## W1-RosVlan — Modelo e limites (após T1206)

- [x] T1210 [I] Migração CHECK vendor/lab_class/trigger playbook
- [x] T1211 [I] `PILOT_VENDOR_CLASSES` / `LAB_CLASSES` / `normalizarVendor`
- [x] T1212 [I] Testes unidade limites + isolamento de escrita de limites
- [x] T1213 [V] `pnpm --filter web test:unit` fatia + typecheck

---

## W2-RosVlan — Catálogo e AWX lab

- [x] T1220 [I] Playbooks ida/rollback bridge-vlan REST (uri, no_log, sem CLI livre; D-7-05 B)
- [x] T1221 [I] Inventário lógico + CONTENT_HASHES + hash script
- [x] T1222 [I] Job templates / registro catálogo homologado (admin)
- [x] T1223 [V] Gate alinhamento (`content_hash`) em lab
- [x] T1224 [D] Runbook catálogo (sem IP/segredo)
- [x] T1225 [I] `dispararRollback` resolve `rollback_playbook_id` (gap herdado do Inc 6; bloqueante do piloto)

---

## W3-RosVlan — Pré-check, matching, UX

- [x] T1230 [I] Matching intenção VLAN → parâmetros tipados bridge-vlan (device routeros) *(determinístico; encadeia pré-check estrutural; sem LLM)*
- [x] T1231 [I] Pré-check web: bridge + tagged/untagged + vlan_id ∈ 3000–3010 + conflito + acesso + host identity *(pré-check estrutural entregue na wave W1; sem I/O real RB5009; W3 encadeia matching→validação)*
- [x] T1232 [I] Códigos de erro + auditoria denied *(`conflict_detected.reason` = código canônico; ALLOWED_FIELDS)*
- [x] T1233 [I] UX: select playbooks homologados (D-7-08 — sem UUID manual) *(seletor W1; W3 preview bridge-vlan params)*
- [x] T1234 [V] Testes unidade pré-check + contrato matriz *(unidade matching + audit + ErrorCode v3; isolamento RLS → T1244/VM)*

---

## W4-A-RosVlan — E2E simulador

- [x] T1240 [V] E2E simulador (opcional — D-7-03 B) — evidência: `docs/ops/evidence/awx-sc133-routeros-vlan-20260916.md` (reexecução 2026-09-17, log `.81` `/tmp/netops-awx-sc133-e2e-20260917-020807.log`; SC-133-A..E pass, B=E-01 ida; finalize gates `.82`/`.80`/`.81` pass)

---

## W4-B-RosVlan — Fase B leitura RB5009 (planejamento + impl. READ)

- [x] T1247 [P] Pacote Fase B leitura (este pacote docs)
- [x] T1248 [P] PM responde D-B-01…10 — **✅ aprovadas** PM Ricardo, 2026-09-17 (A salvo D-B-06 **B**; ver `fase-b-leitura-rb5009.md` §11)
- [x] T1249 [P] Spec/plan/ADR-0037 emenda Fase B aprovados para implementação de leitura — **✅** 2026-09-17 (D-B-07 **A**)
- [x] T1250 [I] Cadastro device lab + credential RO OpenBao (`https_basic`) — **✅** 2026-09-18 em `lab-a`: device `rb5009-lab-ro` + alias `b5009-lab-ro` (porta 443; tags `lab_routeros_vlan`); evidência `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md`
- [x] T1251 [V] Validate HTTPS REST + discovery resource + host_identity confirm — **✅** 2026-09-18 em `lab-a`: validate #1 `host_identity_pending` → confirm PM (tls) → validate #2 `success`; discovery model/os_version present; serial/uptime absent (parser); bridge deferred (D-B-06 **B**)
- [x] T1252 [V] Evidência sanitizada SC-134-R — atualizada `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md` (pass com nota AC-B03 parcial serial/uptime)
- [x] T1253 [D] Runbook operador Fase B leitura — `docs/runbooks/fase-b-leitura-rb5009.md` (retenção D-B-09 **A** + SOP D-B-10 **A**); UX D-B-08 **A** (botão confirm gated + teste unidade)
- [x] T1254 [P] Decisão D-B-06 **B** — diferir GET bridge/port/vlan ao W4-C (sem implementação nestes GETs na Fase B)

Doc: `fase-b-leitura-rb5009.md` · Checklist: `checklists/fase-b-leitura.md`

---

## W4-C-RosVlan — Piloto escrita HW (SC-134 3+1 + hardening T1280–T1288)

> Autonomia de Laboratório · evidências 2026-09-19/20 · B-037 plataforma feito (E3 offline **PENDING_OFFLINE** 2026-09-21).

- [x] T1241 [V] E2E RB5009 lab — Autonomia de Laboratório + guardas (meta 3 idas) — fechado via T1261 / `sc134-escrita-lab-20260919.md`
- [x] T1242 [D] Evidência sanitizada + contagem D-7-04 (3+1) — `docs/ops/evidence/sc134-escrita-lab-20260919.md`
- [x] T1243 [V] Rollback humano catalogado verde (1×) — R1 vlan 3009 na evidência 20260919
- [x] T1244 [V] Isolamento integração VM — coverage/integration `.80` T1245 2026-09-19
- [x] T1245 [V] Gates pré-merge (`coverage:gate` na `.80`, gitleaks) — pass 2026-09-19 (`docs/ops/evidence/t1245-coverage-gate-20260919.md`); worker não tocado
- [x] T1246 [D] Atualizar backlog matriz vendors; fechar incremento — 2026-09-20 (`docs/ops/evidence/piloto-routeros-encerramento-20260920.md` + release note 0045); E3 offline WRITE **PENDING_OFFLINE** (reconciliado 2026-09-21)

---

## Explicitamente fora das tasks

- nftables / DEVICE_INSTALLATION_ALLOWLIST sem auth nomeada (D-7-11)
- LLM / cookie Secure / outros WIP do stash demo
- Produção RouterOS
- Fase B: PUT/PATCH/DELETE na RB5009; apply firewall; confundir auth leitura com escrita

## Phase 5: Convergence

- [x] T1255 [D] Alinhar enunciado de T1250 e checklist Fase B a `https_basic` (username+password OpenBao) — remover premissa “token”/Bearer — per B-034 / `correcao-auth-rest-https-basic.md` (contradicts) — **feito** 2026-09-18
- [x] T1256 [I] Quando autorizado pelo PM: aplicar `0046_routeros_https_basic.sql` na instalação lab alvo e republicar `content_hash` dos playbooks RouterOS no catálogo AWX — per B-034 / ADR-0034 — **feito** 2026-09-18 em `lab-a` (.82): migrador oficial (`OWNER_URL`/`netops_owner`); catálogo `platform.routeros` = `{ssh_password,ssh_key,https_basic}` porta 443; `hash_playbooks.sh --check` OK; versões v1 (inactive) + v2 (active) homologadas em `renove`/`lab` com hashes B-034; auditoria `automation.catalog.published` sanitizada

## Phase 6: Convergence

- [x] T1257 [I] Ligar `livePrecheck` no caminho de execute somente com sessão SC-134 ativa + env — default OFF — fechado via T1280 (`criarLivePrecheckRunner`) — per ADR-0038 / D-C-05 A (`done`)
- [x] T1258 [I] Cadastrar alias WRITE lab (origem RouterOS só `.81`); RO origem só `.82` — **Autorizado pela Política de Autonomia de Laboratório**. Prep: `docs/runbooks/sc134-t1258-write-prep.md` — **feito** alias `rb5009-lab-write` (T1276); uso no launch SC-134 2026-09-19 (`done`)
- [x] T1259 [V] Executar E2E Playwright create+delete `/destinos` + axe em `lab-a` (.82) — **feito** 2026-09-18 (`credenciais-destinos.spec.ts` + preflight BUILD_ID; RCA `docs/reports/2026-09-18-rca-api-health-e2e-3100.md`) — per B-036 (`partial`→fechado)
- [x] T1260 [I] Completar parser discovery RouterOS para `serial_number` / `uptime` (AC-B03 parcial em SC-134-R) — per SC-134-R / T1251 (`done` 2026-09-20 — uptime textual MikroTik + serial factory keys; commit `feat(routeros): ampliar parser de discovery REST`)
- [x] T1261 [V] Sessão SC-134 **3+1** — **pass** 2026-09-19: T1265 `2d51169c-…`; idas VLAN 3008/3009/3010 + rollback humano 3009; evidência `docs/ops/evidence/sc134-escrita-lab-20260919.md`; dual-allowlist+callback apply/remove tags 0; RO/WRITE não revogadas — per Autonomia de Laboratório (`done`)
- [x] T1262 [D] Revisar códigos UI-only vs enum OpenAPI v3 — promovidos ao contrato (ver Phase 8/T1262) — per contrato delta 0045 (`done`)
- [x] T1263 [V] E2E/axe banner SC-134 UX (preview RouterOS VLAN, gate fechado) no harness padrão `.82` — **feito** 2026-09-18 (`automacao-sc134-ux.spec.ts` + device `rtr-routeros-lab-01` em `prepare.ts`) — per UX SC-134 (`missing`→fechado)
- [x] T1264 [I] Pré-checagem Playwright exige `.next/BUILD_ID` com mensagem RCA (falha early vs health 5xx opaco) — **feito** 2026-09-18 — per RCA health E2E (`partial`)
- [x] T1265 [I] Gate server-side HW `409` + tabela + rotas — **código feito**. Sessão API criada na execução lab (após pré-voo). Prep: `sc134-t1265-sessao-api-prep.md` — per ADR-0038 (`done`)
- [x] T1271 [I][D] Playbook/rollback **HW** YAML + slugs + hashes novos (HTTPS `:443`, `extra_vars.target` runtime; ≠ HTTP:8490) — **repo 2026-09-18**. Homologação catálogo DB + launch HW sob Autonomia de Laboratório (guardas) — per D-C-06 (`done` YAML)
- [x] T1272 [D] Allowlist dual: runbook + scripts `sc134-write-egress.sh` / `sc134-dual-vm.sh` (selftest/dry-run). **Apply temporário** autorizado no lab sob Autonomia de Laboratório + trap — per D-C-02 (`done` scripts; apply na sessão T1261)
- [x] T1266 [D][I] Migração: coluna `automation_plan.sod_policy` (`lab_rbac`\|`strict`) NOT NULL; backfill `strict`; CHECK; condicionar `ck_auto_aprovacao` — **feito** (`db/migrations/0047_automation_plan_sod_policy.sql`) — per ADR-0039 C (`missing`→fechado)
- [x] T1267 [I] `resolverSodPolicy` no create do plano (server-only): `lab_rbac` iff `lab_routeros_vlan`+`(routeros,vlan)`; senão `strict`; imutável — **feito** (`apps/web/lib/automacao/sod-policy.ts`, `plans.ts`) — per ADR-0039 C (`missing`→fechado)
- [x] T1268 [I] `approvePlan`/`rejectPlan`/`awx-launch`: SoD pessoas só se `sod_policy=strict`; `lab_rbac` exige RBAC das 3 ações — **feito** (`plans.ts`, `awx-launch.ts`) — per ADR-0039 C (`missing`→fechado)
- [x] T1269 [V] Testes unit/integration/contract: lab_rbac mesmo ator ok; strict/simulador SoD; cliente não seta `sod_policy` — **feito** (`sod-policy.spec.ts`, `automacao-plans.spec.ts`, `awx-launch.spec.ts`, contract v3, `automacao-execute-isolation` lab_rbac) — per ADR-0039 C (`missing`→fechado)
- [x] T1270 [D] Expor `sod_policy` read-only em resposta de plano (delta contrato) + copy UX — **feito** (`planos/route.ts` `.strict()`, `planos-ui.tsx`, tipos/redact) — per ADR-0039 C (`unrequested`→fechado)

## Phase 7: Convergence

- [x] T1273 [D][I] Implementar `apply`/`remove`/`prepare` real em `sc134-write-egress.sh` + orquestração `sc134-dual-vm.sh` sob Autonomia de Laboratório (`NETOPS_SC134_ALLOWLIST_APPLY=1`) — evidência apply+remove 2026-09-18 (`done`)
- [x] T1274 [I] Expor `AWX_BASE_URL` / `AWX_TOKEN` / `AWX_LAB_SERVICE_NAME` no serviço `web` do Compose — dual-VM `.82`→`.81` — per SC-134 arch (`done` compose; `.env` operacional)
- [x] T1275 [D] Homologar no DB lab slugs HW `lab-routeros-vlan-hw` / `lab-routeros-vlan-hw-rollback` + hashes T1271; binding `lab-routeros-hw`; limites `routeros/vlan` — evidência abort SC-134 2026-09-18 (`done` DB)
- [x] T1276 [V] Conta WRITE no RouterOS lab + alias OpenBao `rb5009-lab-write` (`https_basic`, ativa, vault presente) — cadastrado manualmente 2026-09-18; device primary permanece RO `b5009-lab-ro` (D-B-09). Origem box `.81`/32: confirmação offline do operador (sem I/O neste pré-voo). Pré-voo: `docs/ops/evidence/sc134-prevoo-t1279-20260918.md`
- [x] T1277 [V] Backup offline RB5009 evidenciado — ID `rb5009-lab-20260919T000417Z`; binary+RSC SHA256 revalidado 2026-09-19; stubs `sc134-backup-offline-20260919.md` + `sc134-backup-offline-TEMPLATE-20260919.md`; DB `automation_device_backup_evidence`; dumps só user store — per D-C-07 (`done`)
- [x] T1278 [I] Callback/launch **inter-VM** SC-134: caminho `.81`→`web:3443` no `.82` **sem** publish host — Rede-C DNAT underlay `/32` + `DOCKER-USER` tagged `netops-sc134-cbx:*` (`sc134-callback-cross-vm.sh`); overlay `docker-compose.awx-lab-dual-vm-callback.yml` (`extra_hosts` + `AWX_LAB_CALLBACK_URL`); validado live 2026-09-18 (`docs/ops/evidence/t1278-callback-cross-vm-20260918.md`, TLS+claim→204, cleanup tags=0). Launch `.82`→API AWX underlay permanece operacional (porta publicada loopback/underlay lab); T1028 same-host **não** substitui este caminho.
- [x] T1279 [V] Retomar T1261 3+1 — **fechado** com T1261 pass 2026-09-19 (`docs/ops/evidence/sc134-escrita-lab-20260919.md`); pré-voo `docs/ops/evidence/sc134-prevoo-t1279-20260918.md`

## Phase 8: Convergence

> Gerado por `/speckit.converge` após SC-134 3+1 pass (2026-09-19).
> Evidência: `docs/ops/evidence/sc134-escrita-lab-20260919.md`.
> Hardening T1280–T1285: `docs/ops/evidence/sc134-hardening-t1280-t1285-20260919.md` (2026-09-19).

- [x] T1280 [I] Wiring `livePrecheck` (secret-bridge + `clienteVlanLivePrecheckMtls`) em `executePlan`/`dispararRollback` quando `NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK=1` + sessão T1265 — `criarLivePrecheckRunner` + testes unitários — per T1257 / D-C-05 A (`done`)
- [x] T1281 [D][I] Alinhar trigger DB `automation_execution_segregacao` com ADR-0039 C: `sod_policy=lab_rbac` permite `executed_by = created_by`; demais casos executor ≠ solicitante — migração `0049` + integração — per ADR-0039 / D-5-B-02 (`done`)
- [x] T1282 [D][I] Reachability AWX dual-VM: `sc134-awx-api-cross-vm.sh` + orquestrador dual-VM (tags `netops-sc134-awx:*`, trap) — sem tunnel SSH ad-hoc; sem publish 3443 — per T1274 / SC-134 arch (`done`)
- [x] T1283 [I] Rollback automático **somente** simulador: HW (binding/slug) → skip/409 `rollback_automatico_hw_proibido`; nunca auto-rollback na RB5009 — per D-7-07 / ADR-0038 (`done`)
- [x] T1284 [V] Homologar hashes HW (`44907c73…` / `df50983f…`) + contratos + typecheck/lint/unidade/integração fatia — E2E/axe e `coverage:gate` fechados em T1288/T1245 — per T1271/T1275 (`done`)
- [x] T1285 [D][I] Baseline lab `bridge-lab` + `ether2`: módulo + gate RO no `POST` T1265; ausente → abort **sem** auto-criar infra — docs quickstart/P2-5a/checklist — per D-C-08 / P2-5 (`done`)
- [x] T1260 [I] Completar parser discovery RouterOS para `serial_number` / `uptime` (AC-B03 parcial em SC-134-R) — per SC-134-R / T1251 (`done` 2026-09-20) — *antes adiado; fechado no ciclo pilot-close*
- [x] T1289 [D] **B-037** encerramento piloto: revoke WRITE OpenBao + evidência `piloto-routeros-encerramento-20260920.md` + RO retida (cadastro) + E3 offline WRITE **PENDING_OFFLINE** 2026-09-21 — per quickstart/B-037/D-B-09 (`done` plataforma; D-B-10 residual offline)
- [x] T1262 [D] Revisar códigos UI-only vs enum OpenAPI v3 — promovidos `sessao_escrita_nao_autorizada`, `lab_baseline_ausente`, `rollback_automatico_hw_proibido` ao delta + `ErrorCode` OpenAPI; `p2_*` / `credencial_write_ausente` / `live_precheck_*` permanecem UI-only — per contrato delta 0045 (`done`)

## Phase 9: Convergence

> Gerado por `/speckit.converge` pós hardening T1280–T1285 (2026-09-19).
> Evidência: `docs/ops/evidence/sc134-hardening-t1280-t1285-20260919.md`.
> T1280–T1285 implementados no repo; SC-134 3+1 já pass (T1261).

- [x] T1286 [V] Validar **live** T1282: AWX API cross-VM sem tunnel — evidência `t1286-awx-api-cross-vm-live-20260919.md` (auth 200; tags 0; `route_localnet` trap) — per T1282 (`done`)
- [x] T1287 [D][V] Sincronizar AWX Lab `.81`: YAML + rebuild + hashes HW = DB `.82` — evidência `t1287-awx-catalog-sync-20260919.md` — per T1275/T1284 (`done`)
- [x] T1288 [V] E2E Playwright + axe fatia hardening (`automacao-sc134-ux`, `credenciais-destinos`, `automacao`) — evidência `t1288-e2e-axe-hardening-20260919.md` — per T1284/SC-135 (`done`)
- [x] T1289 [D] **B-037** encerramento piloto: revoke WRITE OpenBao + stub `piloto-routeros-encerramento-20260920.md`; RO cadastro retida; E3 offline WRITE **PENDING_OFFLINE** 2026-09-21 (D-B-10) — per quickstart/B-037/D-B-09 (`done` plataforma; residual offline)
