# SC-FTG-W · Agente A — metadata RO/WRITE + probe cofre (sem valor) — 2026-09-25

**Gate:** `SC-FTG-W` (Address Object)  
**Papel:** Agente A · **metadata-only**  
**VM:** `lab-a` (`.82`)  
**Código factual:** **`PENDING_RO_CREDENTIAL_RESEED`**

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T11:40Z |
| tip_campanha | `6150ee8` |
| HEAD_evidência | `c5d4d7d` |
| I/O `.86` | **não** |
| `kv get` / secret-bridge / valor impresso | **não** |
| recriação/rotação de segredo neste ciclo | **não** |

## 1. Aliases (PG · metadata only)

| alias | id (prefix) | auth_method | status | vault_version | vault_path_len | created_at (UTC) | rotated_at (UTC) | devices_bound | env |
|-------|-------------|-------------|--------|---------------|----------------|------------------|------------------|---------------|-----|
| `fortigate-lab-ro` | `6803f3cf…` | `api_token` | `ativa` | **2** | **109** | 2026-09-21T15:49Z | 2026-09-21T15:50Z | **1** | lab |
| `fortigate-lab-write` | `8ea348ba…` | `api_token` | `ativa` | **1** | **112** | 2026-09-25T04:42Z | — | **0** | lab |

`vault_path` **omitido** (somente comprimento). `revoked_at` ambos **null**.

## 2. Checks

| # | Check | Resultado |
|---|-------|-----------|
| 1 | Metadata aliases presente | **PASS** (ambos `ativa` · `api_token`) |
| 2 | RO ≠ WRITE (registros distintos) | **PASS** · ids `6803f3cf…` ≠ `8ea348ba…` |
| 3 | WRITE sem vínculo persistente a device | **PASS** · `devices_bound=0` · zero device com credential WRITE |
| 4 | Device lab inicia em RO | **PASS** · device `fortigate-lab-ro` · `credential_id` → `fortigate-lab-ro` · mgmt lab `.86` · `firewall` |
| 5 | Sessões F2 Forti `status=ativa` | **PASS** · **0** (tabela vazia / total 0) |
| 6 | RO operacional no cofre (sem valor) | **FAIL** · ver §3 |

## 3. Disponibilidade RO no cofre (status only)

Probe via `fetch` no container `web` (`BAO_ADDR` + token app) · corpo **descartado** · **sem** `bao kv get` / secret-bridge.

| Probe | HTTP | Nota |
|-------|------|------|
| `sys/health` | **200** | cofre up |
| `…/metadata/<path RO>` (ADR-0003 / `checkReference`) | **404** | referência inexistente |
| `…/data/<path>?version=2` (versionada PG) | **404** | — |
| `…/data/<path>` (latest) | **404** | — |

**Interpretação:** metadata PG aponta versão **2**, mas o KV **não** tem a referência → RO **não operacional**.

## 4. Código

**`PENDING_RO_CREDENTIAL_RESEED`**

(Metadata PG / SoD / device binding / sessões: verdes neste recorte; bloqueio = cofre RO 404.)

## 5. Instrução UI — reseed RO (somente porque indisponível)

1. UI NetOps em `.82` → Credenciais → alias **`fortigate-lab-ro`** (não WRITE).  
2. Rotacionar / reseed do `api_token` RO **só pela UI** (ponte cofre).  
3. **Nunca** colar token em chat, Git, terminal, argv, env ou evidência.  
4. Após reseed: repetir probe metadata/data → HTTP **200**; validate RO (F1) `success`.  
5. **Não** tocar `fortigate-lab-write` · **não** bind WRITE · **não** I/O `.86` neste passo.

## Confirmações

- [x] Sem push  
- [x] Sem segredo / `.env` / PEM / path completo / valor em evidência  
- [x] Sem `kv get` / secret-bridge  
- [x] Sem recriar/rotacionar neste ciclo  
- [x] Sem tocar appliance `.86`  
