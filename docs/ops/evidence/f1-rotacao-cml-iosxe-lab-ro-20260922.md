# F1 — rotação alias RO `cml-iosxe-lab-ro` · 2026-09-22

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22T00:30Z (aprox.) |
| vm | `lab-a` (`.82`) |
| alias | `cml-iosxe-lab-ro` |
| auth_method | `ssh_password` |
| status | `ativa` |
| operação | **rotação** (mesmo `vault_path`; nova versão no cofre) |
| vault_version | `1` → **`3`** |
| OpenBao metadata | `current_version=3` · 3 versões (sem `kv get` de valor) |
| devices vinculados | 0 atualizados (`validation_required` N/A) |
| commit | **não** (operacional) |
| push | **não** |

> **Não contém** senha, PEM, JWT, token, cookie, `.env` nem fingerprint.

## Declaração

```text
Autorizadas: lab-a (.82) — OpenBao + PG Compose lab
Proibidas: produção · .85/.86 escrita · kv get de valor · versionar segredo
```

## Notas

- Alias **já existia**; não foi recriado (evita `409 conflito`).
- SSH username no worker permanece default de plataforma (`admin`) quando o cofre só guarda `password` — sem alteração de método.
- Sessão live SC-CML-IOSXE-R **não** executada neste passo (só rotação de segredo RO).
- Admin UI continua `PENDING_OPERATOR_TTY` se ainda não houver reset interativo.
