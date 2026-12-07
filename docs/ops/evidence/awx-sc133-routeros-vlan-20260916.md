# Evidência sanitizada — SC-133 RouterOS VLAN simulador (T1240)

**Data UTC:** 2026-09-16 (ensaio falho); **reexecução verde:** 2026-09-17 ~02:08–02:14 (VM local); **finalize gates:** 2026-09-17 ~03:04  
**Incremento:** `specs/0045-piloto-lab-routeros-vlan` · W4-RosVlan · T1240  
**Projeto Compose:** `netops-awx-sc133-routeros`  
**Estado efêmero (fora do Git):** `/tmp/netops-awx-sc133-routeros`  
**Árvore:** working tree em `lab-a` (sync rsync → `.81`)

## Status geral

**PASSOU** — Playwright SC-133 em `netops-e2e-lab` / `10.0.2.81`: **5 passed / 0 failed** (`falhas=0`, exit=0).  
**Finalize gates PASSOU** — `.82` (locais) + `.80` (`coverage:gate`) + `.81` (E2E já acima).  
T1240 marcada **concluída** (`[x]` em `tasks.md`) com esta evidência.

Log E2E: `/tmp/netops-awx-sc133-e2e-20260917-020807.log` (mtime ~02:14 local VM, 2026-09-17).  
Log coverage: `coverage-gate-20260917-030438.log` (`.80`).

### Correção pré-reexecução (matcher + intent)

- `apps/web/lib/automacao/routeros-vlan-intent-match.ts`: filtro `b.toLowerCase() !== "vlan"` — evita capturar "VLAN" como nome de bridge após `bridge` (ex.: texto "bridge VLAN filtering").
- Intent E2E SC-133-B: `SC-133: Criar vlan 3001 na bridge bridge-lab tagged ether2 nome lab-vlan-3001` (bridge explícita `bridge-lab`).
- Sync `.82` → `.81` via `deploy/scripts/sync-to-validation-vm.sh` antes do run (working tree com fixes, `.env`/PKI preservados no destino).

## VMs

| Papel | Hostname | IP |
|-------|----------|-----|
| **Autorizada** — código / docs / gates locais / sync source | `lab-a` | `10.0.2.82` |
| **Autorizada** — `coverage:gate` (integração + cobertura) | `netops-integration` | `10.0.2.80` |
| **Autorizada** — E2E Compose + Playwright | `netops-e2e-lab` | `10.0.2.81` |

**Proibidas neste ensaio:** `.83` / `.84` / `.85` / `.86`; **RB5009 / hardware real**; nftables apply/remove; prune / `down -v`.

## Finalize gates (2026-09-17)

| VM | Gate | Resultado |
|----|------|-----------|
| `.82` | `pnpm --filter web typecheck` | **pass** |
| `.82` | `pnpm --filter web lint` | **pass** |
| `.82` | `pnpm --filter web test:unit` | **pass** (633) |
| `.82` | `pnpm --filter web test:contract` | **pass** (309) |
| `.82` | `pnpm --filter web trace:check` | **pass** |
| `.82` | `gitleaks dir . --no-banner` (8.30.1) | **pass** |
| `.80` | `pnpm --filter web coverage:gate` | **pass** exit 0 (~1894 tests; ~79.61% stmts); log `coverage-gate-20260917-030438.log` |
| `.81` | Playwright SC-133 E2E | **5/5 pass** (já registrado acima) |

**Nota mTLS negativo (`.80`):** ajuste em `mtls-negative.spec.ts` para OpenSSL 3.0 (Ubuntu 24.04) — flags `-not_before`/`-not_after` de 3.4+ não disponíveis; caminho via `openssl ca -batch`. Sem segredos na evidência.

## Resultado Playwright (`.81`, reexecução 2026-09-17)

| Spec | Resultado | Nota |
|------|-----------|------|
| SC-133-A — shell Automação + axe | **pass** (~3.8s) | saúde AWX + axe |
| SC-133-B — fluxo RouterOS VLAN completo | **pass** (~5.9s) | **E-01 ida crítica:** criar → submeter → aprovar 4 olhos → executar |
| SC-133-C — auditoria sanitizada | **pass** (~2.8s) | sem vazamento de segredo na trilha |
| SC-133-D — rollback API / E-02 Tower | **pass** (~1.5s) | caminho condicional; Tower job rollback `status=successful` |
| SC-133-E — RBAC rollback-button | **pass** (~1.3s) | botão ausente sem plano falho |

Resumo do runner:

```
5 passed (17.5s)
PASSOU Playwright SC-133
PASSOU SC-133
- allowlist_present=0
- falhas=0
- FW apply/remove: NÃO executados
== cleanup SC-133 (exit=0) — sem nftables apply/remove; sem -v/prune ==
```

### Tower (sanitizado)

- Rollback catalogado: `lab-routeros-vlan-rollback` (`state=absent`) — job lançado, `status=successful`.

### Allowlist / callback (somente diagnóstico)

Runner reportou allowlist de callback **ausente** (`allowlist_present=0`) e **não** aplicou nftables (pedido explícito).  
E-01 ida (SC-133-B) completou mesmo assim neste ensaio.

## Checklist (VM `.81`)

| Ensaio | Resultado | Referência |
|--------|-----------|------------|
| E-01 ida (pós-check + evidência) | **PASS** | SC-133-B (~5.9s) |
| E-02 rollback catalogado | **PASS** (Tower) | job rollback `successful`; SC-133-D pass |
| axe | **pass** | SC-133-A |
| Audit no-secret | **pass** | SC-133-C |
| Orquestrador + cleanup | **ok** | exit=0; cleanup sem prune/`-v`/nftables |

## Overlays isolados (SC-133)

| Peça | Valor |
|------|--------|
| Overlay web | `deploy/compose/docker-compose.awx-sc133-validation.yml` |
| Overlay lab | `deploy/compose/docker-compose.awx-lab-sc133-validation.yml` |
| Bridges (IFNAMSIZ ≤15) | `sc133-data0` 172.31.**247**.0/24 · `sc133-edge0` 172.31.**248**.0/24 · `sc133lab0` 172.31.**249**.0/24 |
| Portas host | web `127.0.0.1:**23100**:3000` · awx-lab-api `127.0.0.1:**28600**:8080` |
| STATE_DIR | `/tmp/netops-awx-sc133-routeros` via `NETOPS_AWX_SC133_STATE_DIR` |
| PLAYWRIGHT_BASE_URL | `http://127.0.0.1:23100` |

**nftables:** sem `apply`/`remove` neste ensaio.

## Estado Docker pós-ensaio (`.81`)

| Item | Estado |
|------|--------|
| Cleanup do runner | removeu containers/redes do projeto `netops-awx-sc133-routeros` (sem `-v`/prune) |
| Disco | `/` ~20% usado (~62G livres) — sem ENOSPC |

## Acesso SSH `.82`→`.81`

| Item | Estado |
|------|--------|
| Chave | `~/.ssh/lab-a-to-e2e-lab` (IdentitiesOnly + BatchMode) |
| Sync | `RSYNC_RSH=ssh -i …` + `deploy/scripts/sync-to-validation-vm.sh` → OK |
| Validação pré-run | matcher com filtro vlan-ignore; intent com `bridge-lab` |

## Artefatos de orquestração

| Artefato | Caminho |
|----------|---------|
| Spec Playwright SC-133 | `apps/web/tests/e2e/automacao-awx-lab-sc133.spec.ts` |
| Config Playwright | `apps/web/playwright.awx-sc133.config.ts` |
| Runner seed + E2E | `deploy/compose/tests/awx-sc133-e2e.sh` |
| Orquestrador | `deploy/compose/tests/run-awx-sc133-e2e.sh` |
| Env validation | `deploy/compose/tests/awx-sc133-validation-env.sh` |
| Log em `.81` (verde) | `/tmp/netops-awx-sc133-e2e-20260917-020807.log` |
| Log anterior (falha B) | `/tmp/netops-awx-sc133-e2e-20260916-234419.log` |
| Tasks T1240 | `[x]` — E2E simulador verde (A–E) + finalize gates |

## Contrato / gap

- **Sem rotas OpenAPI novas** para SC-133 (reuso v3).
- Gap da coleta anterior (preview `parametro_invalido_lab_routeros_vlan`) **corrigido** pelo filtro vlan-ignore + intent com `bridge-lab`; E-01 comprovado em SC-133-B.

## O que NÃO está neste arquivo

- Tokens AWX, senhas DB/OpenBao, `.env`, claims JWT, chaves privadas PKI.
- IP real de RB5009 ou outro hardware.
- Saída bruta com cookie/segredo; dump OpenBao/PG.

## Assinatura / operador

- **Operador de Plataforma:** reexecução pós-fix matcher+intent (agente em `.82`, E2E SSH em `.81`); finalize gates em `.82`/`.80`  
- **Notas:** T1240 marcada `[x]` com E2E + finalize gates. **Não** autoriza T1241–T1246, SC-134 nem hardware (B-029).
