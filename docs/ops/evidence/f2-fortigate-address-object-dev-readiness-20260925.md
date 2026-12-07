# F2 FortiGate · Address Object — readiness de desenvolvimento (simulado)

**Gate:** `SC-FTG-W` · Address Object  
**Veredito:** **DEV_READY_PENDING_LIVE_PREREQUISITES**  
**Sessão live / allowlist / WRITE bind / launch `.86`:** **não** executados  

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| escopo | desenvolvimento + simulador + dry-run AWX lab — **sem** I/O mutador appliance `.86` |
| evidência | **sintética / lab** — não substitui pré-voo live |

## Bloqueios live conhecidos (revalidados Agente F · 2026-09-25T11:45Z)

| Código | Estado |
|--------|--------|
| `PENDING_RO_CREDENTIAL_RESEED` | cofre RO metadata ativa, valor operacional 404 (Agente A `9652565`) |
| `PENDING_SOD_EXECUTOR` | falta 3º executor ≠ solicitante/aprovador (Agente B `c5d4d7d`) |
| `PENDING_WINDOW_NOT_OPEN` | janela 12:00–14:00Z ainda fechada em 11:39Z (Agente B) |
| `PRECHECK_PLAYBOOK_HASH_DIVERGE` / **T1422** | PG ida HW `80c43bfa…` ≠ tip `75990095…` (Agente C `f3f4475`) |

**Veredito campanha (Agente F):** **`NO_GO_REAL_SESSION`** — evidência `f2-fortigate-sc-ftg-w-agent-f-20260925.md`.  
`DEV_READY` / sim / hashes tip verdes **não** autorizam sessão live.

## Entregas por trilha

### A — Simulador e contratos
- Cenários: create ok · ownership · conflito 409 · idempotente · rollback delete · pós-check ausente · 401/403/500 · rollback partial (não apaga) · VDOM N/A.
- Pytest: **10 passed** (`test_servidor_fortios_address.py`).
- Fail-closed: ownership obrigatório; conflito ≠ overwrite.

### B — AWX / playbooks
- Syntax-check: `lab_fortios_address_object.yml` · `_hw.yml` · rollbacks — **OK** (container AWX `.81`).
- Correção Jinja: `subnet if defined else ip…` (antes `default(ip…)` avaliava `ip` e quebrava create com subnet).
- Hashes disco / `CONTENT_HASHES.md` / unitários alinhados:
  - ida sim `b82039c0…`
  - ida HW `75990095…`
  - rb sim `861cb462…` · rb HW `82ed9d79…`
- Create + idempotente + rollback **contra simulador** `.81` — **PASS** (não `.86`).
- Imagem AWX ainda embute YAML antigo até rebuild; validação feita com YAML corrigido em `/tmp` + sim reconstruído.

### C — Precheck / máquina de estados
- Módulo `f2-fortios-live-prerequisites.ts`: códigos factuais + transitions  
  `PREPARED → PRECHECK_BLOCKED \| GO_REAL_SESSION → EXECUTING → …`.
- `podeIniciarExecucaoF2Fortios` só em `GO_REAL_SESSION`.
- Unit: `f2-fortios-live-prerequisites.spec.ts` — **PASS**.

### D — UX
- Painel: bloqueio live, dev/sim verde, passos humanos mínimos, sem token/FP.
- Unit readiness + contract F1 painel referencia F2 — **PASS**.

### E — Segurança (código)
- Negativos: bypass de transição, pré-condição ausente, policy/VDOM, sem JWT/Bearer no painel, audit module sem campos de segredo.
- `f2-fortios-security-negatives.spec.ts` — **PASS**.
- Parecer: controles de sessão/SoD/ownership no código **fail-closed**; live continua bloqueado pelos pré-requisitos operacionais.

### F — Qualidade
- Ver secção Gates abaixo.

## Passos humanos restantes (mínimo)

1. Reseed `fortigate-lab-ro` pela UI/cofre (token RO válido) até HTTP 200 + validate RO `success`.
2. Criar 3º executor SoD (membership lab) e preencher §6 do formulário humano.
3. Operar só com janela aberta (`12:00–14:00Z` nesta campanha) ou reaprovar se expirada.
4. **T1422** — republicar `content_hash` HW ida no catálogo PG (nova versão `75990095…`; não sobrescrever).
5. Pré-voo SC-FTG-W PASS → só então sessão + allowlist + bind WRITE temporário + ciclo create → RO → rollback → RO absent.

## Confirmações

- Sem push.
- Sem segredo em Git / evidência / chat.
- Sem I/O mutador na Forti `.86`.
- Sem sessão SC-FTG-W real, sem allowlist live, sem launch contra `.86`.

## Gates (2026-09-25)

| Gate | Resultado |
|------|-----------|
| `typecheck` / `lint` (`.82`) | **PASS** |
| `test:unit` (949) | **PASS** |
| `test:contract` (323) | **PASS** |
| worker `gates.sh` | **PASS** (piso connectors/devices) |
| `trace:check` | **PASS** |
| `hash_playbooks.sh --check` | **PASS** (hashes novos address) |
| gitleaks (fatia F2) | **PASS** (sem leaks); repo inteiro ainda tem JWT em `secrets/lab-ro/*` pré-existentes |
| `coverage:gate` (`.80`) | **PASS** na 2ª corrida · 80.23% global · 2228 testes; 1ª corrida falhou em `worker-harness` (build imagem flaky) → suite isolada **PASS** |
| E2E `f1-readiness` (`.81`) | **FAIL ambiental** (painel F1 Forti ausente / opção CML) — fora da fatia F2; UX F2 coberta por unit+contract |
| Sim AWX create/idempotente/rollback | **PASS** (simulador `.81`; YAML corrigido via `/tmp`) |

**Veredito final:** `DEV_READY_PENDING_LIVE_PREREQUISITES`
