-- 0057 · netops_app pode renovar timeout_at na execução.
-- O rollback renova o prazo da execução original (+30 min) no mesmo UPDATE
-- que marca rollback_pendente. O GRANT da 0038 não inclui a coluna, então
-- o Postgres recusa e a rota vira 500. Não reescreve a 0038.

GRANT UPDATE (timeout_at) ON automation_execution TO netops_app;
