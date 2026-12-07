# SC-FTG-W · Agente B — alias WRITE + pré-voo metadata-only — 2026-09-25

**Host:** `lab-a` (`.82`)  
**Tip:** `2c0bcc0`  
**Gate:** `SC-FTG-W`  
**Escopo:** metadata Postgres + OpenBao status — **sem** `kv get`, **sem** sessão, **sem** bind, **sem** I/O `.86`, **sem** push  

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T02:27Z |
| tip | `2c0bcc0` |
| postgres | `compose-postgres-1` · user `netops_boot` · db `netops` |
| openbao | `compose-openbao-1` · status only · initialized=true · sealed=false · v2.0.3 |
| veredito | **`PENDING_WRITE_CREDENTIAL`** |

## Tabela de aliases (metadata)

| alias | presente | status | auth_method | vault_version | device_link_count |
|-------|----------|--------|-------------|---------------|-------------------|
| `fortigate-lab-ro` | sim | `ativa` | `api_token` | 2 | 1 |
| `fortigate-lab-write` | **não** | — | — | — | — |
| `cml-iosxe-lab-write` | sim | `ativa` | `ssh_password` | 1 | 0 |

`vault_path` omitido de propósito (sensível).

## Confirmações

| Check | Resultado |
|-------|-----------|
| `fortigate-lab-write` | **ABSENT** |
| Device Forti com bind WRITE | **0** (device `fortigate-lab-ro` ligado só a `fortigate-lab-ro`) |
| Sessões F2 Forti ativas (`automation_f2_fortios_write_session`) | **0** (total rows = 0) |
| Sessão iniciada neste ciclo | **não** |
| Bind WRITE | **não** |
| I/O `.86` | **não** |
| Alias/token criado pelo agente | **não** |

## Artefato de registro humano (sanitizado)

`docs/runbooks/sc-ftg-w-fortigate-lab-write-ui.md` — instruções UI sem valores de segredo.

## Commit

Deixado **uncommitted** para o integrator (preferência do pedido).
