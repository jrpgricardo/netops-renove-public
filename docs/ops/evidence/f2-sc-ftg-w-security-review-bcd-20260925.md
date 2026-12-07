# SC-FTG-W · Agente F — security review pós B/C/D — 2026-09-25

**Gate:** `SC-FTG-W` (Address Object)  
**Papel:** Agente F · Segurança (somente leitura + correção bloqueador/alto)  
**VM:** `lab-a` (`.82`)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T12:48Z |
| tip_revisado | `f3da8bb` (+ `6d129e3` attr `no-bypass`; tip campanha pode avançar) |
| commits | `2a1d104` (C sim) · `bf6b11d` (D UX) · `f3da8bb` (B tests) |
| F prévio wire | `982912c` / `f2-sc-ftg-w-security-review-dev-20260925.md` |
| I/O `.86` | **não** |
| `kv get` / secret-bridge / valor cofre / `.env` / PEM / JWT | **não** |
| mutação live / allowlist / launch | **não** |
| correção de código | **não** (sem bloqueador/alto inequívoco) |
| push | **não** |

## Escopo

| Área | Artefatos tocados / cruzados |
|------|------------------------------|
| C sim | `servidor_fortios_policy.py` · `test_servidor_fortios_address.py` · `f2-fortios-address-convergence.ts` |
| D UX | `f2-fortios-readiness-panel.tsx` · `lab-readiness-campaign-copy.ts` · `erros-ui.ts` · `f2-fortios-readiness.ts` · audit negatives |
| B tests | create-preflight / session-guards / execute-w7 / rollback-w8 / live-prereqs / write-session / cleanup |
| Libs guardas | create-preflight · write-binding · write-session · live-prerequisites · execute/rollback · redact |

---

## 1. Matriz de bypass (código — commits C/D/B)

| Tentativa | Guarda | Resultado |
|-----------|--------|-----------|
| SoD | `PENDING_SOD_EXECUTOR` + plano `strict` | fail-closed (EXTERNAL) |
| RO/WRITE separation | create: WRITE≠RO; bind: 422 se iguais; trap restore RO | fail-closed |
| TLS anti-TOFU / HI | live: HI 1º; sim `tls_hi` → 403 sem mutação | fail-closed |
| Hash pinning | create-preflight pin tip vs PG; B cobre diverge/formato | fail-closed |
| Allowlist mínima | cleanup snapshot residual; sem CIDR amplo nos diffs | fail-closed |
| Cleanup | `withF2FortiosWriteBinding` finally; PASS exige residual 0 | fail-closed |
| Ownership AO | sim: marker obrigatório; DELETE + policy-bound 409; classifier `ownership_incorrect` | fail-closed |
| UI bypass gates | painel `data-f2-fortios-gate-locked="true"`; sem `onClick` execute | **ausente** |
| GO implícito create | `f2_fortios_go_implicito_proibido` + `go_real_session: false` | fail-closed |
| Flags UX otimistas | assertFlags mascara WRITE/HW/hash → 409 | fail-closed (B) |

**Conclusão bypass:** C/D/B **reforçam** fail-closed; **não** abrem atalho live.

---

## 2. Classificação

### Bloqueadores operacionais (impedem live)

| ID | Código | Estado | Nota |
|----|--------|--------|------|
| **F-B1** | `PENDING_RO_CREDENTIAL_RESEED` | **permanece** | EXTERNAL — reseed UI |
| **F-B2** | `PENDING_SOD_EXECUTOR` | **permanece** | EXTERNAL — 3º + §6 |
| **F-B3** | janela | **revalidar no live** | Reassess 12:00Z aberta; tip 12:48Z ainda na faixa 12–14Z — **não** autoriza GO sozinha |
| **F-B4** | T1422 / hash PG | **SUPERSEDED** (campanha) | `T1422_PASS` documentado; create ainda pin-check factual |

D pré-check RO objeto: **DEFERRED** (não desbloqueia).

### Alto (código)

**Nenhum** nos diffs C/D/B + libs cruzadas.

### Médio (residual — não autorizam GO)

| ID | Tema | Nota |
|----|------|------|
| **F-M2** | Live prereqs flag-driven | Avaliador puro; create factual + sessão + HW + SoD strict cobrem mutação. GO só pré-voo humano. |
| **F-M3** | SoD 3-pessoas vs runtime 2-way | Strict: solicitante≠aprovador e ≠executor; **não** força `approved_by≠executed_by`. 3º = EXTERNAL. |
| **F-M4** | Cleanup audit dedicado | D: sem `automation.f2_fortios_cleanup.*`; residual via snapshot + revoke/restore (fail-closed se inventada). |

### Baixo

| ID | Tema | Nota |
|----|------|------|
| **F-L1** | `ehGoRealSession` aceita `PRECHECK_PASS` | Avaliador live só emite GO \| FAIL — cosmético |
| **F-L2** | Semântica janela NOT_OPEN vs REAPPROVAL | Sem bypass |
| **F-L4** | Classifier: `address_ownership_conflict` → `name_conflict` | Ainda `ok:false` |
| **F-L5** | UX aliases `PASS`/`ABORTED` | Copy apenas; painel gate-locked |
| **F-L6** | Sim: sem DELETE policy | Refs address←policy só via PUT; DELETE address permanece fail-closed se vinculado |

### Contagens

| Severidade | Qtd |
|------------|-----|
| bloqueador operacional | **2** ativos (F-B1, F-B2) + janela revalidar |
| alto código | **0** |
| médio | **3** |
| baixo | **5** |

F-M1 (wire bind) permanece **RESOLVIDO** (`03bc56d`/`3d34c0e`).

---

## 3. Vereditos

```text
MERGE_LOCAL_CODIGO=GO
GO_REAL_SESSION=NO_GO
LIVE_ENQUANTO_EXTERNAL=NO_GO
bloqueador_operacional_ativo=2 alto_codigo=0 medio=3 baixo=5
correcao_codigo=não
```

| Veredito | Decisão |
|----------|---------|
| **Merge-local (código B/C/D)** | **GO** — sem bypass bloqueador/alto; sim/UX/tests reforçam guards |
| **Live / sessão real** | **NO_GO_REAL_SESSION** enquanto EXTERNAL (RO + SoD; janela revalidar; T1407 deferred) |

---

## 4. Ações humanas mínimas

1. Reseed `fortigate-lab-ro` UI → HTTP 200 + validate RO success  
2. 3º executor SoD + §6 formulário  
3. Revalidar janela no instante do pré-voo/live  
4. Pré-voo PASS → T1407 sessão única Address Object  

---

## Confirmações

- [x] Sem `.86` / kv get / secret-bridge / valor de segredo / `.env` / PEM / JWT  
- [x] Sem mutação live / sessão / allowlist / launch / Proxmox / CML / RouterOS / RB5009  
- [x] Sem correção de código (não havia bloqueador/alto)  
- [x] Sem enfraquecer gates / pisos  
- [x] Sem push  
