# Inc 3A validation — ubuntu@10.0.2.10 (2026-09-02 09:43 UTC)

**Command:** `bash deploy/compose/tests/run-inc3a-validation-gates.sh`  
**Repo:** `~/netops`  
**Branch:** `feature/inc3a-reconciliacao-nautobot` (commit `a001a1e`)  
**Exit code:** 0  
**Log (VM):** `/tmp/netops-inc3a-gates-20260902-094326.log`

## Per-task (T533–T537)

| ID | Section | Result |
|----|---------|--------|
| T533 | `validar-reconciliacao-nautobot.sh` (11 casos API + mTLS, projeto isolado) | PASS |
| T534 | E2E `reconciliacao.spec.ts` + axe | PASS |
| T535 | typecheck, lint, unit, contract, trace | PASS |
| T536 | `test:integration` + `coverage:gate` | PASS |
| T537 | Worker gates (imagem Docker test) + gitleaks probe | PASS |

## Correções pré-gates (PKI / Compose)

- `PKI_DIR` em `deploy/compose/pki/issue.sh` para emitir CA no `STATE_DIR` efêmero
- Bridge names ≤15 chars (`inc3a-data0`, `inc3a-edge0`, `inc3a-cli0`)
- Portas overlay `28443/28444/13000` (`!override`) para evitar conflito com stack legado
- `BAO_APP_TOKEN` = root no env isolado; migrações até 0018 + `ALTER ROLE` para senhas efêmeras

## Constraints observed

- Projeto Compose: `netops-inc3a-validation` (volumes/redes próprios)
- Sem prune, sem `down -v`, stack legado `compose_*` intacto
- `deploy/compose/.env` legado não alterado

## Nota

Este registro documenta a execução bem-sucedida na VM. O log completo permanece em `/tmp` no host de validação; reexecutar o orquestrador reproduz a evidência.
