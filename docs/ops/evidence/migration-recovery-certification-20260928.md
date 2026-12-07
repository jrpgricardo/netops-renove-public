# Certificação de migrations — 2026-09-28

Banco efêmero `postgres:16-alpine`, usuário bootstrap `netops_boot`, banco `netops`. Sem volume do Compose.

Comando: `pnpm exec vitest run tests/integration/migrate-idempotente.spec.ts` em `apps/web`.

Resultado: 1 teste, passou em 37,6 s.

- 55 arquivos `.sql` aplicados pelo `db/migrate.ts`.
- Segunda execução: `0 migração(ões) aplicada(s)` e nenhuma linha `✔`.
- Ledger: 55 checksums SHA-256 de 64 hex.
- `automation_f2_cml_iosxe_write_session`: RLS e FORCE RLS, sem GRANT DELETE para `netops_app`, índice único `automation_f2_cml_iosxe_write_session_one_active_device`.
- `automation_playbook`: RLS ligado e coluna `content_hash`.
- Checksum de `0001_base.sql` alterado para valor inválido: exit 1, mensagem de divergência, SQL não reexecutado.
- Upgrade: banco `netops_up` até a 0054 sem coluna `binding_state`; migrador completo aplicou a 0055; default contém `nenhum`; terceira execução também com 0 aplicadas.

O contêiner do teste foi encerrado pelo harness. O Postgres do Compose não foi alvo.

Coverage em `10.0.2.80`, worktree `f1-coverage` em `f8a0f98`, `NETOPS_VITEST_SERIAL=1`: 246 arquivos passaram, 2 ignorados; 2474 testes passaram, 33 ignorados. Statements 81,49%. `lib/automacao` 90,03%. `lib/db/migrate-ledger.ts` 100% de linhas. Sem falha de piso. Log `/tmp/netops-coverage-mig-20260928.log`.

E2E não rodou: não houve mudança de UI. A imagem `compose-web-1` está parada desde 2026-09-23; o rebuild não foi executado. O Dockerfile passa a falhar o build se a 0055 ou o módulo do ledger faltarem.
