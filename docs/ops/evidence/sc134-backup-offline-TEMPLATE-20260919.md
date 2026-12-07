# Evidência preenchida — backup offline (T1277 / D-C-07)

**Origem template:** `docs/runbooks/sc134-backup-offline-TEMPLATE.md`  
**Dumps:** somente user store · **nunca** git

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-19T00:04:17Z |
| operador | lab / PM Ricardo (offline box) |
| método | `backup binário` + RSC sanitizado |
| local_armazenamento | user-agent-store `rb5009-lab-backups/` |
| checksum_ou_tamanho | binary SHA256 `97448c23322984b63ba90452f1c8c8752d98920a6a8ace15314da71a53d1c76e` (34837 B) |
| device_label_logico | `RB5009-lab` |
| sc134_auth_ref | Autonomia de Laboratório · pré-voo T1279 |
| backup_id | `rb5009-lab-20260919T000417Z` |
| rsc_sanitized_sha256 | `fa356f3fd7dcf01226fe4e4c47764f6bb40e46748e631aec84e1cda90ac7adfc` |
| db_evidence_id | `acbc02d6-4b81-4592-b8fb-8af65aa0f0d5` |
| restauracao_testada | `N/A nesta sessão` |
| contém_segredos_no_git | **não** |

## Confirmações

- [x] Backup gerado offline no equipamento lab  
- [x] Arquivo **não** anexado a PR/chat/commit  
- [x] RO/WRITE **não** em texto claro neste formulário  
- [x] Fail-closed: evidência presente → D-C-07 verde para pré-voo  

Stub consolidado: `docs/ops/evidence/sc134-backup-offline-20260919.md`
