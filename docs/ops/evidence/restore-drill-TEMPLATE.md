# Restore drill B-004 — YYYYMMDD

Template de evidência **sanitizada** (SR-041-01 / SR-070). Copiar para `restore-drill-YYYYMMDD.md` após o drill, ou deixar o script gerar o stub.

| Campo | Valor |
|---|---|
| data_utc | |
| ambiente | clone efêmero `netops-drill-…` · VM Linux (hostname do inventário oficial — ver `docs/runbooks/topologia-vms-netops.md`) |
| modo | `stack-completo` \| `standalone-pg` |
| duracao_s | |
| resultado | `pass` \| `fail` \| `dry-run` |
| artefato_sha256 | |
| artefato_ref | path em `/var/tmp` no host (não versionar o dump) |
| openbao | hash do snapshot \| `N/A` (modo standalone) \| `procedimento documentado em RECOVERY.md; snapshot não versionado` |
| operador | PENDENTE — aguarda assinatura do Operador de Plataforma |
| notas | |

Assinatura Operador de Plataforma: ________________  Data: ________

## Proibido neste arquivo

Senhas, tokens, dumps (`*.dump` / `*.sql.gz` / snapshot raft), connection strings,
payload de tenant, `.env`, certificados privados, claims JWT, saída bruta `psql`/`bao`.
