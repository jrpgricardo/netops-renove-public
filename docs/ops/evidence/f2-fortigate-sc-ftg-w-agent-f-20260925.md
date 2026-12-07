# SC-FTG-W · Agente F — segurança + convergência (somente leitura) — 2026-09-25

**Gate:** `SC-FTG-W` (Address Object)  
**Papel:** Agente F · classificação + bypass audit + converge gate  
**VM:** `lab-a` (`.82`)  
**Veredito:** **`NO_GO_REAL_SESSION`**

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T11:45Z |
| tip_campanha | `8819909` (pós A–C + E) |
| fontes A/B/C | `9652565` · `c5d4d7d` · `f3f4475` |
| I/O `.86` | **não** |
| `kv get` / secret-bridge | **não** |
| mutação live / allowlist / launch | **não** |
| mutate `tasks.md` (converge) | **não** (sem gap factual novo) |

## Fontes cruzadas

| Fonte | Artefato |
|-------|----------|
| A | `f2-fortigate-sc-ftg-w-agent-a-20260925.md` → `PENDING_RO_CREDENTIAL_RESEED` |
| B | `f2-fortigate-sc-ftg-w-agent-b-20260925.md` → `PENDING_SOD_EXECUTOR` + `PENDING_WINDOW_NOT_OPEN` |
| C | `f2-fortigate-sc-ftg-w-agent-c-20260925.md` → `PLAYBOOK_HASH_DIVERGE` / **T1422** |
| D/live | **DEFERRED** (fora deste ciclo) |
| E | hardening paralelo (`8819909` negativos; write-binding presente) |
| Código | `f2-fortios-live-prerequisites.ts` · `session-guards.ts` · `create-preflight.ts` · `write-session.ts` · `write-binding.ts` · `cleanup-precheck.ts` · `precheck.ts` · `execute.ts` |
| Parecer prévio | `f2-security-parecer-codigo-20260925.md` · `campanha-security-parecer-final-20260925.md` · `h-f2-m2-live-wiring-20260925.md` |
| Formulário | `docs/runbooks/sc-ftg-w-address-object-human-decision.md` |
| Tasks 0047 | Phase 6 · T1422 + T1407 abertos |

---

## 1. Classificação

### Bloqueadores (impedem `GO_REAL_SESSION` / live 3+1)

| ID | Código / fato | Origem | Nota |
|----|---------------|--------|------|
| **F-B1** | `PENDING_RO_CREDENTIAL_RESEED` | A | Metadata RO ativa (v2); cofre metadata/data **404** — RO não operacional |
| **F-B2** | `PENDING_SOD_EXECUTOR` | B | Só 2 memberships lab; §6 sem executor ≠ solicitante/aprovador |
| **F-B3** | `PENDING_WINDOW_NOT_OPEN` | B | Janela 12:00–14:00Z; em 11:39Z ainda fechada (`PENDING_WINDOW_REAPPROVAL` **não** aplica) |
| **F-B4** | `PRECHECK_PLAYBOOK_HASH_DIVERGE` / **T1422** | C | PG ida HW `80c43bfa…` ≠ tip/pin/container `75990095…` |

D/live permanece **DEFERRED** — não conta como desbloqueio.

### Altos (código)

Nenhum bypass de segurança encontrado neste recorte.

### Médios (residual pré-live — não autorizam GO)

| ID | Tema | Evidência | Ação sugerida (pré-T1407) |
|----|------|-----------|---------------------------|
| **F-M1** | WRITE bind trap | Helper `f2-fortios-write-binding.ts` + `withF2FortiosWriteBinding` existem (E); **não** há caller no path `execute.ts` — precheck HW exige alias WRITE no device | Live 3+1 **deve** usar `withF2FortiosWriteBinding` (try/finally); abort se WRITE bound fora de sessão |
| **F-M2** | Live prereqs puros | `avaliarPreRequisitosLiveF2Fortios` continua flag-driven; create revalida só factual PG (H-F2-M2) — RO vault/SoD/janela ficam EXTERNAL | Manter GO só após pré-voo humano; não tratar create/`DEV_READY` como live |

### Baixos

| ID | Tema | Nota |
|----|------|------|
| **F-L1** | Nomenclatura janela | B usa `PENDING_WINDOW_NOT_OPEN`; código mapeia `!windowValid` → `PENDING_WINDOW_REAPPROVAL` (expirada/ausente/fechada). Sem bypass — só semântica |
| **F-L2** | UX snapshot | `bloqueiosLiveConhecidosF2Fortios` falha primeiro em RO; não espelha T1422/janela no snapshot documental |
| **F-L3** | DomainError map | Assimetria residual `f2_fortios_write_ausente` (parecer C/H) — cosmético |

### Contagens

| Severidade | Qtd |
|------------|-----|
| bloqueador (operacional) | **4** |
| alto (código) | **0** |
| médio | **2** |
| baixo | **3** |

---

## 2. Matriz de bypass (código — sem atalho)

| Tentativa | Guarda | Resultado |
|-----------|--------|-----------|
| RO cofre 404 / metadata-only | `PENDING_RO_CREDENTIAL_RESEED` / `PRECHECK_RO_VAULT_UNAVAILABLE` | fail-closed no avaliador live |
| SoD sem 3º executor | `PENDING_SOD_EXECUTOR` | fail-closed |
| Janela inválida / não aberta | `windowValid=false` → `PENDING_WINDOW_REAPPROVAL` | fail-closed (B: factual `NOT_OPEN`) |
| TLS HI drift | `PRECHECK_HOST_IDENTITY_DRIFT` (precede RO) | fail-closed |
| Hash PG ≠ tip pin | `create-preflight` + `session-guards` → `PRECHECK_PLAYBOOK_HASH_DIVERGE` | **create sessão bloqueado** até T1422 |
| Claim GO no create / flags UX otimistas | `f2_fortios_go_implicito_proibido` | fail-closed |
| Execute HW sem sessão | `assertSessaoEscritaF2Fortios` → `f2_fortios_sessao_obrigatoria` | fail-closed |
| Execute HW sem WRITE no device | `precheck.ts` → `f2_fortios_write_ausente` | fail-closed |
| FSM `PREPARED→EXECUTING` | `transicionarSessaoF2Fortios` | arco inexistente |
| PASS com allowlist/WRITE residual | `podePassarComCleanup` / cleanup snapshot | fail-closed |
| `DEV_READY` / sim verde | `avaliarDevReadinessF2Fortios` | **não** emite `GO_REAL_SESSION` |

**Conclusão bypass:** código **não** permite atalho para live enquanto F-B1…F-B4 persistirem. Create ≠ GO (`go_real_session: false` no snapshot).

---

## 3. `/speckit.converge` (0047)

| Item | Avaliação |
|------|-----------|
| T1422 | Já documenta PG `80c43bfa…` ≠ tip `75990095…` — C confirma, sem gap novo |
| T1407 | Já documenta RO + SoD + janela + sem mutação — A/B confirmam |
| Phase artificial | **não** |
| Append `tasks.md` | **não** — byte-for-byte intacto |

**Outcome converge:** **converged** quanto a gaps de *código/tasks* novos; bloqueios restantes são **EXTERNAL/operacionais** já listados.

---

## 4. Veredito

```text
NO_GO_REAL_SESSION
bloqueador_operacional=4 alto_codigo=0 medio=2 baixo=3
converge_tasks_append=não
```

Live 3+1 / allowlist / launch `.86` / bind WRITE **proibidos** até pré-voo PASS após ações humanas abaixo.

---

## 5. Ações humanas mínimas (ordem)

1. **Reseed RO** — UI `.82` alias `fortigate-lab-ro` até cofre HTTP **200** na versão do alias + validate RO `success` (sem chat/Git/`kv get`).
2. **SoD** — criar 3º usuário com membership lab ≠ `admin@renove.test` ≠ `executor-lab@renove.test`; preencher §6 do formulário humano.
3. **Janela** — só operar com `12:00Z ≤ now ≤ 14:00Z` (ou reaprovar nova janela se expirar).
4. **T1422** — `admin_plataforma` republicar **nova versão** do playbook HW ida no catálogo PG (`75990095…`; **não** sobrescrever v1).
5. **Pré-voo** SC-FTG-W completo → só então sessão + allowlist mínima + `withF2FortiosWriteBinding` + 3+1 (T1407).

---

## Confirmações

- [x] Sem `.86` / kv get / secret-bridge / valor de segredo  
- [x] Sem mutação live / sessão / allowlist / launch  
- [x] Sem append artificial em `tasks.md`  
- [x] Sem push  
