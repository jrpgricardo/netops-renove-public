# Gitleaks — 5 findings (2026-08-31)

## Ambiente

- Local (macoslab): `gitleaks dir .` → **0 leaks** (sem `deploy/compose/.env` no disco).
- VM `ubuntu@10.0.2.10:~/netops`: **5 leaks**.

## Findings

| # | Path:line | RuleID | Chave (valor omitido) | Classificação |
|---|-----------|--------|------------------------|---------------|
| 1 | deploy/compose/.env:1 | generic-api-key | POSTGRES_PASSWORD | Segredo de lab no disco; não versionado |
| 2 | deploy/compose/.env:2 | generic-api-key | APP_DB_PASSWORD | idem |
| 3 | deploy/compose/.env:3 | generic-api-key | NETOPS_ADMIN_PASSWORD | idem |
| 4 | deploy/compose/.env:4 | generic-api-key | BAO_ROOT_TOKEN | idem |
| 5 | deploy/compose/.env:5 | generic-api-key | BAO_APP_TOKEN | idem |

## Contexto

- Arquivo **não** está no índice git; coberto por `.gitignore` (`.env`).
- `deploy/scripts/sync-to-validation-vm.sh` **exclui e protege** `.env` no destino (`--exclude` + `--filter='P ...'`). Não veio por sync acidental do Mac (local não tem o arquivo).
- `gitleaks dir .` varre o disco, não o índice — mesmo motivo documentado no `.gitleaks.toml` para PKI / `.next`.
- Scan anterior transitório: `apps/web/tests/e2e/.e2e-state.json` (vault-service-token) — arquivo já ausente; não está nos 5 atuais.

## Recomendação

1. **Não** afrouxar regras nem allowlist por padrão de segredo.
2. Allowlist **mínima por caminho de artefato** (opcional, alinhada à PKI), se o gate na VM for `gitleaks dir .`:
   - `'''deploy/compose/\.env$'''`
   - opcional: `'''deploy/compose/\.env\..*'''` (já gitignored)
3. Alternativa operacional: na VM, rodar gitleaks só sobre árvore sem `.env` / confirmar ausência antes do gate.
4. **Corrigir** só se o arquivo estiver versionado ou sincronizado para o repo — hoje não está.

## Motivo escrito (se allowlist for aplicada)

Exceção por caminho de artefato de Compose na VM de validação (senhas/tokens gerados localmente, nunca commitados). Regras padrão intactas; segredo em código de aplicação continua sendo achado.
