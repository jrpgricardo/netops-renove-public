-- 0059 · Uma sessão SC-134 ativa por device.
-- O create da aplicação recusa a segunda linha; o índice fecha a corrida.
-- Não reescreve a 0048. Sessão revogada sai do predicado e não bloqueia a próxima.

CREATE UNIQUE INDEX IF NOT EXISTS automation_sc134_write_session_one_active_device
  ON automation_sc134_write_session (device_id)
  WHERE status = 'ativa' AND device_id IS NOT NULL;
