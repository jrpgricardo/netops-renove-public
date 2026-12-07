# Plan: Resiliência de migrações

## Decisão

O ledger oficial (`schema_migrations`) só guardava o nome do arquivo. Um SQL já aplicado e depois editado era ignorado. O migrador passa a gravar SHA-256 na mesma transação da aplicação. Reexecução igual é no-op. Conteúdo diferente aborta. SQL histórico não é reescrito.

A coluna entra por `ALTER TABLE` no próprio `db/migrate.ts`, porque a tabela do ledger é do migrador, não de uma migration numerada.

## O que não muda

- Papéis `netops_boot`, `netops_owner`, `netops_app`.
- RLS, grants e a migration 0055 já existente.
- Caminho de leitura de segredo. `checkReference` continua em metadata.

## Teste

PostgreSQL efêmero Testcontainers. Senha do papel de bootstrap é a do harness (`boot`), não segredo de laboratório. O volume do Compose não é alvo.
