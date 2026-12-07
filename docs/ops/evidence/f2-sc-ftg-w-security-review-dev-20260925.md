# SC-FTG-W · Agente F — security review (read-only) — 2026-09-25

**Gate:** `SC-FTG-W` (Address Object)  
**Papel:** Agente F · Segurança  
**VM:** `lab-a` (`.82`)  
**Tip:** `3310917` (~WIP paralelo possível)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T12:39Z |
| tip_revisado | `3310917` |
| wire bind execute | `03bc56d` |
| wire bind rollback | `3d34c0e` |
| reassess janela | `3310917` / `f2-fortigate-sc-ftg-w-reassess-window-20260925.md` |
| I/O `.86` | **não** |
| `kv get` / secret-bridge / valor cofre | **não** |
| mutação live / allowlist / launch | **não** |
| correção de código | **não** (sem bloqueador/alto inequívoco) |

## Escopo inspecionado

| Área | Artefatos |
|------|-----------|
| Bind WRITE | `f2-fortios-write-binding.ts` · `execute.ts` · `rollback.ts` |
| Create / live | `f2-fortios-create-preflight.ts` · `f2-fortios-live-prerequisites.ts` · `f2-fortios-session-guards.ts` · `f2-fortios-write-session.ts` |
| Cleanup / AO | `write-cleanup-snapshot.ts` · `f2-fortios-cleanup-precheck.ts` · `f2-fortios-address-convergence.ts` · `f2-fortios-address-precheck.ts` |
| Playbooks HW | `lab_fortios_address_object_hw.yml` · `rollback_fortios_address_object_hw.yml` |
| Migrations | `0053_automation_f2_fortios_write_session.sql` · `0054_lab_fortios_address_object_catalog.sql` |
| Negativos | `f2-fortios-security-negatives.spec.ts` · `automacao-execute-w7` / `rollback-w8` |
| Cruzamento | A=`9652565` · B=`c5d4d7d` · C=`f3f4475` · F prévio=`ff96edc` · reassess janela |

---

## 1. Matriz de controles (código)

| Controle | Postura | Evidência |
|----------|---------|-----------|
| **Bypass SoD** | Fail-closed live + strict no plano | `PENDING_SOD_EXECUTOR` no avaliador; Forti ≠ `lab_rbac` RouterOS → `resolverSodPolicy` → **`strict`**; approve/execute negam `created_by === actor` |
| **RO / WRITE** | Separados + bind temporário | Aliases distintos; `write.id === ro.id` → 422; create exige WRITE catalogado ≠ RO; **sem** kv get |
| **TLS anti-TOFU** | Precedência HI | `hostIdentityOk` é o 1º gate live; `host-identity.ts` confirma sem TOFU; playbook `validate_certs` default `true` |
| **Hash pin** | Tip pin vs PG | `F2_FORTIOS_HW_CONTENT_HASH_PINS` ida `75990095…` / rb `82ed9d79…` = disco tip; create → `PRECHECK_PLAYBOOK_HASH_DIVERGE` se PG diverge |
| **Allowlist** | Cleanup fail-closed | FSM → PASS exige snapshot residual 0 (sessão/WRITE/nft/allowlist) |
| **Cleanup** | Trap/finally WRITE | `withF2FortiosWriteBinding` restore RO em sucesso/falha; PASS sem cleanup → `CLEANUP_INCOMPLETE` |
| **Ownership AO** | Marcador obrigatório | Playbooks + `avaliarConvergenciaAddressF2Fortios`: `netops-f2:<correlation>` no comment; DELETE só com ownership |

### Wire bind (delta vs F prévio `ff96edc`)

| Item | Antes (F-M1) | Agora |
|------|--------------|-------|
| Helper trap/finally | presente | presente |
| Caller `execute.ts` HW | **ausente** | **`withF2FortiosWriteBinding` envolve pré-check+launch** (`03bc56d`) |
| Caller `rollback.ts` HW | **ausente** | **paridade execute** (`3d34c0e`) |
| Falha bind | — | bloqueia AWX; restore no `finally` |
| Segredo no launch | — | bridge injeta token **em memória** no launch (device volta a RO após return — esperado) |

**F-M1 resolvido** (não reabre como médio de wiring).

---

## 2. Classificação

### Bloqueadores operacionais (impedem live / `GO_REAL_SESSION`)

| ID | Código | Estado @12:39Z | Nota |
|----|--------|----------------|------|
| **F-B1** | `PENDING_RO_CREDENTIAL_RESEED` | **permanece** | A + reassess: cofre RO 404 |
| **F-B2** | `PENDING_SOD_EXECUTOR` | **permanece** | B + reassess: só 2 memberships; §6 sem 3º |
| **F-B3** | janela | **limpo** | Reassess: `janela_aberta_agora=sim` (12:00–14:00Z) |
| **F-B4** | `PRECHECK_PLAYBOOK_HASH_DIVERGE` / **T1422** | **permanece** | C: PG ida `80c43bfa…` ≠ tip `75990095…` |

### Alto (código)

**Nenhum.** Sem bypass inequívoco nos paths revisados; sem correção neste ciclo.

### Médio (residual — Integrator / pré-T1407)

| ID | Tema | Nota |
|----|------|------|
| **F-M2** | Live prereqs flag-driven | `avaliarPreRequisitosLiveF2Fortios` não revalida cofre/SoD/janela a partir de I/O; create factual + sessão + precheck HW + SoD strict cobrem mutação. GO só após pré-voo humano. |
| **F-M3** | SoD 3-pessoas vs runtime 2-way | Código strict: solicitante ≠ aprovador e solicitante ≠ executor; **não** força `approved_by ≠ executed_by`. 3º distinto = EXTERNAL (membership + §6 + flag live). Sem bypass de mutação sozinho. |

### Baixo

| ID | Tema | Nota |
|----|------|------|
| **F-L1** | `ehGoRealSessionF2Fortios` aceita `PRECHECK_PASS` | Avaliador live só emite `GO_REAL_SESSION` \| `PRECHECK_FAIL` — cosmético |
| **F-L2** | Semântica janela | B usou `PENDING_WINDOW_NOT_OPEN`; código mapeia `!windowValid` → `PENDING_WINDOW_REAPPROVAL` |
| **F-L3** | Cleanup nft real | FSM só snapshot puro; trap nft operacional permanece fora do módulo (documentado) |

### Contagens

| Severidade | Qtd |
|------------|-----|
| bloqueador operacional | **3** (F-B1, F-B2, F-B4; F-B3 limpo) |
| alto código | **0** |
| médio | **2** |
| baixo | **3** |

---

## 3. Matriz de bypass (sem atalho)

| Tentativa | Guarda | Resultado |
|-----------|--------|-----------|
| GO implícito no create / flags UX | `f2_fortios_go_implicito_proibido` · `go_real_session: false` | fail-closed |
| Execute/rollback HW sem sessão | `f2_fortios_sessao_obrigatoria` | fail-closed |
| HW sem device_id | deny antes do bind | fail-closed |
| Bind WRITE sem RO / WRITE=RO / já WRITE | DomainError bind | fail-closed |
| Hash PG ≠ pin tip | create-preflight | **create bloqueado** até T1422 |
| PREPARED→EXECUTING | FSM | arco inválido |
| PASS com allowlist/WRITE residual | `CLEANUP_INCOMPLETE` | fail-closed |
| Objeto sem ownership / fora `netops-lab-` | playbook + precheck + convergence | fail-closed |
| `DEV_READY` | readiness | **não** emite `GO_REAL_SESSION` |

---

## 4. Vereditos

```text
MERGE_LOCAL_CODIGO=GO
GO_REAL_SESSION=NO_GO
bloqueador_operacional=3 alto_codigo=0 medio=2 baixo=3
F-M1_wire_bind=RESOLVIDO
```

| Veredito | Decisão |
|----------|---------|
| **Merge-local (código)** | **GO** — bind execute/rollback + create-preflight + cleanup/ownership sem bypass alto; commits `03bc56d`/`3d34c0e` fecham F-M1 |
| **Live / sessão real** | **NO_GO_REAL_SESSION** — RO + SoD + T1422 |

---

## 5. Ações humanas mínimas (Integrator / operação)

1. Reseed `fortigate-lab-ro` UI → cofre HTTP **200** + validate RO success  
2. 3º executor SoD + §6 formulário  
3. T1422 — republicar **nova versão** PG ida HW `75990095…` (sem overwrite)  
4. Pré-voo PASS → só então T1407 (sessão + allowlist mínima + 3+1)

---

## Confirmações

- [x] Sem `.86` / kv get / secret-bridge / valor de segredo  
- [x] Sem mutação live / sessão / allowlist / launch  
- [x] Sem correção de código (não havia bloqueador/alto inequívoco)  
- [x] Sem push  
