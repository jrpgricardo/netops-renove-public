# Compatibilidade de upgrade — 2026-09-28

Baseline: migrations `0001`–`0054` aplicadas pelo migrador oficial num banco efêmero `netops_up`, com `NETOPS_MIGRATIONS_DIR` apontando só para esses arquivos. Sem dump, sem dado de laboratório, sem segredo.

Depois o mesmo migrador rodou no diretório completo.

Resultado, no teste `migrate-idempotente.spec.ts`:

- Antes da 0055, `binding_state` não existia.
- A 0055 foi a única marcada como aplicada nessa segunda passada.
- `binding_state` ficou com default `nenhum`.
- Nova execução no schema atual: 0 migrações aplicadas.

Integridade já presente no schema atual do mesmo teste: RLS do catálogo `automation_playbook`, coluna `content_hash`, RLS da sessão F2 CML.

`hash_playbooks.sh --check`: exit 0, 14 playbooks OK. Nenhum job AWX.

Contratos: `pnpm --filter web test:contract` — 339 testes, exit 0. Nenhuma mudança de status HTTP nesta campanha.

Não houve incompatibilidade que exigisse migration corretiva nova. A 0055 histórica não foi reescrita.
