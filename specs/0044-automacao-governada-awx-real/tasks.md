# Tasks: Incremento 6 — AWX Real (laboratório)

**Data**: 2026-09-14 · **Versão**: 2.0  
**Spec**: `specs/0044-automacao-governada-awx-real/spec.md`  
**Plan**: `specs/0044-automacao-governada-awx-real/plan.md`  
**ADRs**: 0033–0036 aprovados (PM Ricardo, 2026-09-13) · D-6-01…12 = A

Legenda: `[P]` planejamento · `[I]` implementação · `[E]` execução lab · `[V]` validação  
Cada identificador de tarefa aparece uma única vez neste arquivo, numa única linha de checkbox.

Histórico (prosa, sem identificadores): W0 aprovado em 2026-09-13; W1–W4 entregues no lab
isolado; callback live mTLS + Claim A, SC-119 (A/B/C/F), D-6-11 (`ok=14 fail=0`) e
`coverage:gate` EXIT 0 (tmux, 2026-09-14) documentados em `docs/ops/evidence/` e
`docs/reports/2026-09-14-*`. B-029 e B-030 permanecem adiados no backlog. Hardware real e
W5/W6 do Incremento 4.1 ficam fora.

---

## W0 — Planejamento

- [x] T1000 [P] Criar branch `feature/awx-real-execucao-governada` a partir de `main`
- [x] T1001 [P] Criar árvore `specs/0044-automacao-governada-awx-real/`
- [x] T1002 [P] `spec.md` — FR/SR/SC + D-6 + US1–US8
- [x] T1003 [P] `plan.md` — W0–W4-AwxReal
- [x] T1004 [P] `data-model.md`
- [x] T1005 [P] `research.md`
- [x] T1006 [P] `quickstart.md`
- [x] T1007 [P] `tasks.md`
- [x] T1008 [P] `contracts/api-automacao-governada-v3.yaml`
- [x] T1009 [P] `contracts/permission-matrix.md` — sem células `?`
- [x] T1010 [P] `checklists/requirements.md` e `quality.md`
- [x] T1011 [P] ADR-0033 proposta (AWX lab dedicado)
- [x] T1012 [P] ADR-0034 proposta (inventário/templates)
- [x] T1013 [P] ADR-0035 proposta (token + injeção)
- [x] T1014 [P] ADR-0036 proposta (sims antes de hardware)
- [x] T1015 [P] PM responde D-6-01…12 — 2026-09-13, todas A (PM Ricardo)
- [x] T1016 [P] Incorporar D-6 nos contratos, matriz, data-model e ADRs — 2026-09-13
- [x] T1017 [P] Relatório Fase 0 / plano final para autorização de implementação — 2026-09-13
- [x] T1018 [P] PM autoriza início de W1-AwxReal (código + Compose lab) — 2026-09-13

---

## W1 — Instância, saúde, PKI, allowlist

- [x] T1020 [I] Compose separado `docker-compose.awx-lab.yml` pin `netops/awx-lab-api:0.1.0` (rede `172.31.253.0/24`) — 2026-09-13
- [x] T1021 [I] Migração `0043_automacao_awx_real_lab.sql` — 2026-09-13
- [x] T1022 [I] `GET /api/automacao/awx/saude` — 2026-09-13
- [x] T1023 [I] Runbook PKI `docs/runbooks/awx-lab-pki-callback.md` — 2026-09-13
- [x] T1024 [I] Token/URL só runtime/OpenBao (`.env.example`; sem valor no git) — 2026-09-13
- [x] T1025 [V] Unidade fail-closed saúde AWX (`automacao-awx-health`) — 2026-09-13
- [x] T1026 [V] Isolamento org A vs B (instância) — 2026-09-15 VM `automacao-awx-real-isolation.spec.ts` 23/23 passed (137s)
- [x] T1027 [V] Worker `test_no_automation_awx.py` + `gates.sh` — 2026-09-13 EXIT 0 (264 passed; fronteira 5/5)
- [x] T1028 [I] Allowlist temporária de lab — 2026-09-14 tags `netops-awxw3-callback:*` apply/remove com trap (`netops-awx-w3-validation`)

---

## W2 — Catálogo, inventário, drift

- [x] T1030 [I] Extensão `automation_playbook` (hash/homologação/lab_only) — 2026-09-13
- [x] T1031 [I] `automation_inventory_binding` + `lab_class` — 2026-09-13
- [x] T1032 [I] `automation_playbook_alignment` + `GET .../alinhamento` — 2026-09-13
- [x] T1033 [I] Playbooks Ansible IOS-XE VLAN + FortiOS + rollbacks + hashes — 2026-09-13
- [x] T1034 [I] Inventário estático `inventory/lab.ini` — 2026-09-13
- [x] T1035 [I] Pré-check lab + drift antes do cliente AWX — 2026-09-13
- [x] T1036 [V] Unidade drift → `awx_drift` — 2026-09-13
- [x] T1037 [V] Unidade sem binding → `alvo_nao_laboratorio` — 2026-09-13
- [x] T1038 [V] Unidade `fora_do_piloto` 422 — 2026-09-13

---

## W3 — Launch, callback, simuladores, rollback

- [x] T1040 [E] Launch Tower real (sem mock) — 2026-09-13/14 smoke + SC-119 + D-6-11
- [x] T1041 [E] Playbooks com `credential_injection` sem eco do segredo — 2026-09-13
- [x] T1042 [E] Simuladores IOS-XE VLAN + FortiOS — 2026-09-13/14 Compose lab + stack W3
- [x] T1043 [E] Callback mTLS + claim AWX ponta a ponta — 2026-09-14 live Claim A; status=sucesso
- [x] T1044 [I] Replay idempotente do callback — 2026-09-14 `awx-callback-mtls` + live
- [x] T1045 [E] Pós-check real; `sucesso_parcial` com job vivo — 2026-09-14
- [x] T1046 [E] Rollback catalogado contra simuladores — 2026-09-14 D-6-11 `ok=14 fail=0`
- [x] T1047 [V] Segregação 403 + deny lab auditados — 2026-09-14 SC-119 F
- [x] T1048 [V] Varredura sem segredo em logs/artifacts/trilha/extra_vars — 2026-09-14
- [x] T1049 [V] Isolamento A vs B em execução real — 2026-09-14 isolation no coverage + live

---

## W4 — Runbooks, evidência, gates, fechamento

- [x] T1060 [I] Runbooks lab (operação/PKI/allowlist) + apêndice `netops-awx-w3-validation` — 2026-09-14
- [x] T1061 [I] Pasta `docs/ops/evidence/` sanitizada — 2026-09-14 template + `awx-w3-lab-20260914.md`
- [x] T1062 [I] UX indicador de saúde/alinhamento — 2026-09-15 SC-119-A E2E+axe passed (23s); log VM `/tmp/netops-awx-w3-t1062-sc119a-manual-20260915-042601.log`
- [x] T1063 [V] Contrato v3 ↔ matriz ↔ `packages/contracts` + homologar — 2026-09-13/14
- [x] T1064 [V] Unidade + contrato da fatia no Mac — 2026-09-13
- [x] T1065 [V] `coverage:gate` + worker gates — 2026-09-14 tmux EXIT 0; 188 files / 1886 tests; All files 79,8%; `lib/automacao` 92,34%
- [x] T1066 [V] E2E/axe SC-119 VLAN + FortiOS — 2026-09-14 A/B/C/F passed; D/E via D-6-11
- [x] T1067 [V] Critério D-6-11 (10 idas + 4 rollbacks) — 2026-09-14 `ok=14 fail=0`
- [x] T1068 [P] Convergência 0044 + relatório final — 2026-09-14
- [x] T1069 [P] B-029 no backlog (hardware futuro; D-6-09 A) — adiado
- [x] T1070 [V] Isolamento RLS `automation_awx_instance` / bindings A vs B — 2026-09-15 `automacao-awx-real-isolation` 23/23 (0043 instance/binding/alignment)
- [x] T1073 [E] Compose AWX lab na VM + smoke ping/launch — 2026-09-13 binds `127.0.0.1`; Bearer 200
- [x] T1077 [I] `POST …/homologar` com `content_hash` obrigatório — 2026-09-14
- [x] T1081 [V] Stack isolada + seed serviço AWX + callback live lab→web:3443 — 2026-09-14
- [x] T1086 [P] Commit W1–W3 sob pedido explícito do PM — 2026-09-14 (sem merge/push automático)
- [x] T1094 [V] `docker stop musing_lewin` (órfão TC) — 2026-09-14 Exited (0); volumes intactos

---

## Fora de escopo

- W5/W6 do Incremento 4.1; hardware real; produção; merge/push sem pedido explícito;
  `docker prune` / alteração de firewall sem autorização nomeada.
