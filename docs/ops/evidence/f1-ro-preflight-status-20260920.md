# F1 — preflight status aliases RO (metadata-only)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-21T00:25Z |
| tip_repo | `c8bed46` (main local, ahead of origin) |
| vm | `lab-a` (.82) Compose |
| compose | openbao healthy · postgres healthy · web up · worker up |
| escopo | metadata Postgres + OpenBao **LIST/metadata** — **sem** `kv get` / `secret/data` / secret-bridge |
| proibido_neste_ciclo | criar alias · auth `.85`/`.86` · allowlist · revelar valor · push |

> **Não contém** senha, token, JWT, `api_token`, PEM, FP completo, `.env`, UUID de org/env, nem dump KV.

---

## Veredicto por gate (READY | PENDING_AUTH | BLOCKED)

| Gate | Status preflight | Motivo objetivo |
|------|------------------|-----------------|
| **SC-CML-R** | **PENDING_AUTH** | Aliases `cml-controller-ro` e `cml-iosxe-lab-ro` **ausentes** em PG e OpenBao; segredo **não** disponível neste chat → integrador **não** autorizado a criar via UI neste ciclo |
| **SC-FTG-R** | **PENDING_AUTH** | Alias `fortigate-lab-ro` **ausente** em PG e OpenBao; segredo **não** disponível neste chat → idem |
| READY | **não** | Nenhum alias F1 RO ativo |
| BLOCKED (política/infra) | **não** | Compose/OpenBao/Postgres respondem; ausência = `credential_pending`, não `blocked_by_policy` |

`operational_state` documental: `readiness` → **`credential_pending`**.

Stubs alinhados: `sc-cml-r-leitura-PENDING.md` · `sc-ftg-r-leitura-PENDING.md` (não marcar `pass`).

---

## Separação explícita de credenciais (não misturar)

| Alias lógico | Gate | Alvo | Kind / método esperado (docs) | ≠ |
|--------------|------|------|-------------------------------|---|
| `cml-controller-ro` | SC-CML-R | controller CML `.85` | JWT sessão (`authenticate` → Bearer) | ≠ IOS-XE SSH · ≠ Forti `api_token` · ≠ WRITE |
| `cml-iosxe-lab-ro` | SC-CML-R | nó IOS-XE no CML | `ssh_password` ou `ssh_key` | ≠ JWT controller · ≠ Forti · ≠ WRITE |
| `fortigate-lab-ro` | SC-FTG-R | appliance FortiOS `.86` | `api_token` **RO** | ≠ CML JWT · ≠ IOS-XE SSH · ≠ WRITE · cofre **nunca** na `.86` (D-F-04) |

Um segredo / um alias / um alvo. Controller CML **≠** nó IOS-XE **≠** FortiGate.

---

## Status por alias (Postgres + OpenBao)

Consulta PG (`credential`: `alias`, `auth_method`, `status` apenas; **sem** imprimir `vault_path`):

| Alias | PG | auth_method | status | OpenBao metadata | PENDING_AUTH |
|-------|----|-------------|--------|------------------|--------------|
| `cml-controller-ro` | **ausente** | — | — | **ABSENT** | **sim** |
| `cml-iosxe-lab-ro` | **ausente** | — | — | **ABSENT** | **sim** |
| `fortigate-lab-ro` | **ausente** | — | — | **ABSENT** | **sim** |
| variantes (`cml-controller-ro-lab`, `cml-lab-ro`, `fortigate-lab-ro-api`, `fortios-lab-ro`) | **ausente** | — | — | **ABSENT** | N/A |

### WRITE F1 — confirmação negativa

| Alias WRITE probe | PG | OpenBao metadata |
|-------------------|----|------------------|
| `cml-controller-write` · `cml-iosxe-lab-write` · `fortigate-lab-write` · `cml-write` · `fortigate-write` · `fortios-lab-write` | **0** linhas | **ABSENT** |

**Nenhum** alias WRITE F1 presente.

### Controles não-F1 no mesmo escopo (contexto)

| Alias | auth_method | status | Nota |
|-------|-------------|--------|------|
| `b5009-lab-ro` | `https_basic` | `ativa` | RouterOS lab — **fora** SC-CML-R / SC-FTG-R |
| `rb5009-lab-write` | `https_basic` | `revogada` | RouterOS — **fora** F1 |

Device CML/Forti: **0**. Device presente: `rb5009-lab-ro` → `b5009-lab-ro`.

`audit_log`: `credential.create`×2 · `credential.revoke`×1 (RouterOS); **0** hits `params_masked` com aliases F1.

---

## Evidência OpenBao (LIST / metadata only)

| Check | Resultado |
|-------|-----------|
| `bao status` | Initialized · unsealed · **Storage Type = inmem** |
| mount `secret/` (KV) | presente |
| `bao list secret/metadata` | vazio (`No value found`) |
| `bao kv list` sob `org/<uuid>/env/<uuid>/credential` | vazio |
| `bao kv metadata get` aliases F1 + WRITE + controle RouterOS | **ABSENT** (todos) |
| `kv get` / `secret/data/*` / secret-bridge | **não executados** |

Nota: PG tem `vault_path` tipado `org/<uuid>/env/<uuid>/credential/<alias>` para RouterOS, mas o KV **inmem** atual não tem metadata correspondente — reforça ausência F1 neste cofre vivo; **sem** reconstituição de valor.

---

## Confirmações negativas (este ciclo)

| Ação | Feito? |
|------|--------|
| Criar credential / alias / escrever KV | **não** |
| Auth / probe login `.85` ou `.86` | **não** |
| Apply allowlist / nftables | **não** |
| `kv get` / secret-bridge read / colar valor | **não** |
| Push / merge remoto | **não** |

Segredo **não** disponível no chat → UI de criação **não** autorizada neste ciclo → manter **PENDING_AUTH**.

---

## Próximo passo (integrador humano, fora do chat)

1. Auth datada **D-CML-02** / **D-F-02** + material RO **fora** do repositório/chat.
2. Criar aliases RO na UI (`.82`/`.81`) — um por alvo; kinds separados.
3. Revalidar **só metadata** (`alias` + `status=ativa` + OpenBao metadata presente).
4. Só então sessão RO (serializar SC-CML-R → SC-FTG-R).

Referências: `f1-ro-alias-status-20260920.md` · `f1-ro-session-preflight-checklist-20260920.md` · runbooks `sc-cml-r-leitura.md` / `sc-ftg-r-leitura.md`.
