-- 0056 · Uma sessão F2 Forti ativa por device.
-- O create da aplicação recusa a segunda linha; o índice fecha a corrida.
-- Não reescreve a 0053. device_id nulo (histórico) fica de fora do índice.

CREATE UNIQUE INDEX IF NOT EXISTS automation_f2_fortios_write_session_one_active_device
  ON automation_f2_fortios_write_session (device_id)
  WHERE status = 'ativa' AND device_id IS NOT NULL;
