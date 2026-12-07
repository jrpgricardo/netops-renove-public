# Relatório — W1/W2 parcial AWX Real (laboratório)

**Data**: 2026-09-13 · **Branch**: `feature/awx-real-execucao-governada`  
**Incremento**: 6 / `specs/0044-automacao-governada-awx-real/`  
**Commit de planejamento**: `2aa1feb` · **Implementação**: no working tree — **sem commit**

---

## Tarefas concluídas

### Planejamento (já commitado)
- W0: spec/plan/contratos/ADRs 0033–0036 · D-6-01…12 **A** · T1018 autorizado
- Commit: `docs(inc6): planejar AWX real de laboratório`

### Implementação (disco, sem commit) — T1018–T1035

| ID | Entrega |
|----|---------|
| T1020 | `deploy/compose/docker-compose.awx-lab.yml` — pin `netops/awx-lab-api:0.1.0`, rede **`172.31.253.0/24`** |
| T1021 | Migração `db/migrations/0043_automacao_awx_real_lab.sql` |
| T1022 | `GET /api/automacao/awx/saude` + `lib/automacao/awx-health.ts` |
| T1023 | Runbook `docs/runbooks/awx-lab-pki-callback.md` |
| T1024 | Token/URL só runtime (`.env.example`; sem segredo no git) |
| T1025 | Unidade fail-closed saúde AWX |
| T1030–T1032 | Extensão catálogo, inventory binding, alignment + rotas |
| T1033–T1034 | Playbooks Ansible + hashes + `inventory/lab.ini` |
| T1035–T1038 | Pré-check lab/drift + unidade |
| T1042 (parcial) | Simuladores `servidor_iosxe_vlan.py` / `servidor_fortios_policy.py` |
| T1060 (parcial) | Runbooks operação + allowlist **proposta** |
| T1063–T1064 | Contrato v3 parity + unidade Mac |
| Extra | RBAC 4 ações novas; `redact.ts`; regra `.cursor/rules/subagentes-modelo.mdc` |

### Ainda abertos (críticos)
- **T1026 / T1070** — spec integração A vs B das tabelas 0043 **ainda não existe** (fatia automacao-* verde ≠ fecha)
- **T1028** — allowlist nftables: só proposta; **não aplicada**
- **T1040–T1049 / T1066 / T1074** — E2E/axe SC-119 inexistente; W3 launch produto + callback mTLS
- **T1072** — `coverage:gate` **em execução** na VM (não fechar sem EXIT)
- Fase Convergence: ver tabela abaixo

---

## Evidências VM (2026-09-13)

Fontes: revisão segurança · integração RLS · SC-119 avaliação · worker logs `/tmp/worker-gates-full-vm.log` · smokes deste corte.

| Fato | Evidência | Status |
|------|-----------|--------|
| Bind localhost | YAML `127.0.0.1:18500/18470/18480` + `ss` + `docker compose ps` | ✅ |
| Compose lab UP | api + 2 sims Up; rede `172.31.253.0/24` | ✅ |
| Sync protege `.env` lab | `P`/`exclude` em `deploy/compose/awx-lab/.env` | ✅ |
| Ping sem Bearer | `401 nao_autorizado` | ✅ |
| Ping autenticado | Bearer → **200** (`version`/`active_node` lab) | ✅ |
| Launch VLAN + rollback | jobs **11** successful · **13** successful (com `credential_injection`) | ✅ |
| Launch Forti tipado + rollback | jobs **14**/**15** successful (sem any/any/all) | ✅ |
| T1028 nftables | Proposta apenas | ❌ **não aplicada** |

---

## Arquivos (resumo)

**Modificados** (vs HEAD): 21 arquivos, +425 / −108 (libs Corte B, contracts, ADRs aprovados, specs).

**Novos principais**:
- `apps/web/lib/automacao/{awx-health,inventory-lab,alignment}.ts`
- `apps/web/app/api/automacao/{awx/saude,inventario-lab,catalogo/.../alinhamento}/`
- `db/migrations/0043_automacao_awx_real_lab.sql`
- `deploy/compose/docker-compose.awx-lab.yml` + `deploy/compose/awx-lab/**`
- simuladores + 3 runbooks
- 5 specs de teste (unit+contract)

**Não incluir em commit**: `.cursor/settings.json`, `.env`, caches, `__pycache__`.

---

## Gates executados (Mac local)

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | ✅ EXIT 0 |
| `pnpm --filter web lint` | ✅ EXIT 0 |
| Fatia unit+contract (10 files / 119 tests) | ✅ EXIT 0 |
| `hash_playbooks.sh --check` | ✅ 4/4 |
| `gitleaks` em awx-lab + runbooks + libs | ✅ no leaks |
| `coverage:gate` completo | ❌ **EXIT 1** (~90 min) — 3 testes falhos / 1810 passed: absences + rbac-matrix (fatia AWX, **já corrigidos** no tree) + audit-latency p95 713>500 (carga VM). 35 arquivos integração marcados FAIL por skip/setup (mTLS/worker harness), sem AssertionError adicional. **T1072 não fecha.** |
| Contratos absences+rbac (pós-correção) | ✅ Mac EXIT 0; VM revalidando |
| E2E/axe SC-119 | ❌ **spec inexistente** |
| Worker `gates.sh` | ✅ EXIT 0 — 264 passed; cov 95,67%; connectors 91%; devices 98% |
| `test_no_automation_awx.py` | ✅ 5 passed (T1027/T1071) |
| Integração fatia automacao-* | ✅ 5 files / 37 tests — **não** cobre tabelas 0043 (T1026 aberto) |
| Compose + smoke ping/launch | ✅ T1073 — ping Bearer 200; jobs 11/13/14/15 successful |

---

## Cobertura

`coverage:gate` **EXIT 1** (não inventar piso verde). Falhas atribuíveis à fatia AWX:
1. `automation.awx.health.read` fora de `semEfeito` em absences → **corrigido**
2. backticks `` `lab_class` `` na matriz geravam ação fantasma `automation.lab_class` → **corrigido**
3. `ALLOWED_FIELDS` para `automation.inventory.binding.manage` → **corrigido**

Residual não-AWX: `audit-latency` p95 sob contenção da VM (3,3 Gi RAM + lab + Testcontainers).

Reexecutar `coverage:gate` após sync das correções antes de fechar T1072.

---

## Decisões dentro da autonomia

1. Pin de motor lab = **`netops/awx-lab-api:0.1.0`** (subset Tower v2), não Operator/AAP (`latest` proibido).
2. Rede lab = **`172.31.253.0/24`** (`.251` já usada pelo Inc 3A).
3. Allowlist host: **só proposta** escrita; zero `nftables` aplicado (**T1028 não feita**).
4. Subagentes: regra permanente `inherit` em sessão Auto.
5. Portas publicadas do lab só em **`127.0.0.1`** (YAML + VM).

---

## Divergências / riscos / pendências

| Item | Nota |
|------|------|
| Edição concorrente | Vários subagentes tocaram os mesmos arquivos; reconciliado (lint/typecheck verdes) |
| T1028 | **Não marcar feito.** PM autoriza **pelo nome** ou confirma que fica só proposta (T1076) |
| T1073 | Smoke Bearer + launches sequenciais verdes; jobs paralelos sem token falharam antes (rc=2) — launch exige `credential_injection` |
| T1074 / SC-119 | Playwright lab inexistente; axe de produto não rodou (web :3000 ausente) |
| T1026/T1070 | Lacuna de spec integração nas 3 tabelas 0043 |
| Callback mTLS | Gap TTL claim ~30s (+tol. 60s) vs job até ~60s — **decisão PM abaixo** (T1075) |
| Publish playbook | Ainda sem rota HTTP; quando existir, exigir `content_hash` (T1077) |
| Hardware | B-029 adiado (D-6-09 A) |

---

## Decisão necessária ao PM — callback mTLS / claim (T1075 · T1043)

Contexto (`docs/runbooks/awx-lab-pki-callback.md` §5): claim atual `TTL_SEGUNDOS = 30` (+ `TOLERANCIA_RELOGIO_SEGUNDOS = 60` ⇒ ~90 s no pior caso). Job lab pode consumir até `AWX_LAB_JOB_TIMEOUT_S` default **60 s** antes do callback. Claim emitida no `launch` pode expirar antes do POST.

**Escolha uma (claim — rotular A/B/C para o PM):**

| Opção | O que é | Trade-off |
|-------|---------|-----------|
| **A** | Claim de propósito distinto (`aud` próprio, TTL mais longo) só para callback de execução | Novo tipo em `ContextoClaim`/`ClaimPayload`; muda superfície de identidade |
| **B** | `awx-lab-api` pede claim nova no momento do callback | Inverte o modelo (hoje só `web` assina); segundo round-trip |
| **C** | Manter claim de 30 s: job lab síncrono/rápido (sims em ms) para caber em ~90 s | Mais simples; frágil se job/timeout crescer |

**Transporte até `web:3443` (separado; rede/firewall — também precisa de OK nomeado):**

| Opção | Como | Trade-off |
|-------|------|-----------|
| **Rede-A** | Segunda rede: `awx-lab-api` também em `netops-edge0` | Precisa regra `DOCKER-USER` / pode puxar T1028 |
| **Rede-B** | Publicar `3443` no host e apontar `NETOPS_CALLBACK_URL` | Amplia superfície; hoje `3443` não é publicado |

Nenhuma das opções acima está escolhida nem implementada neste corte.

---

## Allowlist temporária — proposta (NÃO APLICADA)

Fonte: `docs/runbooks/awx-lab-allowlist-proposta.md` · evidência VM: sem regras nft AWX.

- Rede Compose lab: `172.31.253.0/24` (`netops-awxlab0`)
- Portas publicadas (defaults): API `18500`, IOS-XE sim `18470`, FortiOS sim `18480` — **só `127.0.0.1`**
- **Sem** `0.0.0.0/0`
- Isolamento atual: ausência de rota compartilhada com produção (+ loopback)
- **Pergunta ao PM (T1076)**: autoriza **T1028 pelo nome** agora, ou mantém só a proposta?

---

## Sugestão de commit (quando autorizar — T1078)

```
feat(inc6): W1/W2 AWX lab — Compose, migração 0043, saúde, inventário e drift

Entrega controlador lab (Tower subset), simuladores VLAN/FortiOS, pré-check
lab/drift, RBAC v3 e runbooks. Sem firewall aplicado, sem hardware, sem push.
```

---

## Próximo passo sugerido

1. **Decisão PM**: claim A/B/C (+ transporte Rede-A/Rede-B se for codificar T1043).
2. **Decisão PM**: T1028 pelo nome ou só proposta.
3. Reexecutar `coverage:gate` na VM (correções absences/rbac/redact já no tree; residual `audit-latency` sob carga).
4. Spec integração A vs B das tabelas 0043 (T1070) e Playwright SC-119 (T1074) — W3.
5. Commit (T1078) só sob pedido explícito.
