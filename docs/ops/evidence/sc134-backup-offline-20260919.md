# Evidência T1277 — backup offline RB5009 lab (sanitizado)

**Gate:** SC-134 pré-voo · **Incremento:** `0045`  
**Resultado:** `pass` · dumps **fora** do git (user store offline)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-19T00:04:17Z |
| backup_id | `rb5009-lab-20260919T000417Z` |
| device_id | `cdf36ce9-0637-4977-8496-f199ac2f6d76` |
| device_class | `RB5009UG+S+` |
| routeros | `7.18.2` |
| método | `backup binário` + export RSC (sanitizado offline) |
| local_armazenamento | user-agent-store `rb5009-lab-backups/` (não git) |
| reference | `REFERENCE.json` no user store (sem senhas) |
| binary_sha256 | `97448c23322984b63ba90452f1c8c8752d98920a6a8ace15314da71a53d1c76e` |
| binary_bytes | `34837` |
| rsc_sanitized_sha256 | `fa356f3fd7dcf01226fe4e4c47764f6bb40e46748e631aec84e1cda90ac7adfc` |
| rsc_sanitized_bytes | `615` |
| redactions_rsc | serial-number, software-id, password/secret fields |
| db_evidence_id | `acbc02d6-4b81-4592-b8fb-8af65aa0f0d5` |
| db_source | `offline:rb5009-lab-20260919T000417Z` |
| contém_segredos_no_git | **não** |
| credential_once_file | presente no store · **não** lido · **não** versionado |

## Contas (metadados REFERENCE — sem senha)

| name | role | nota |
|------|------|------|
| `netops-ro` | read-only | retida |
| `netops-lab-rw` | lab-write | grupo `netops-lab-write`; `password_in_reference=false` |

## Confirmações

- [x] Backup gerado offline; binary SHA256 conferido no store  
- [x] RSC sanitizado SHA256 conferido  
- [x] Metadados gravados em `automation_device_backup_evidence`  
- [x] Nenhum `.backup` / `.rsc` / `CREDENTIAL-ONCE` commitado  

## Nota de guarda

REFERENCE indica `address_limit=lab-LAN-/24` na conta WRITE — para SC-134 o alvo operacional continua **origem `/32` da `.81`** na allowlist dual (D-C-02). Ajustar no box se ainda estiver amplo antes do launch.
