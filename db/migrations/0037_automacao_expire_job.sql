-- 0037 · Incremento 5 / Corte A · rotina de expiração no agendador.
--
-- Frequência canônica: 15 minutos (AUTOMATION_EXPIRE_INTERVAL_MS em runner.ts).
-- Justificativa: TTL dos planos em `aguardando_aprovacao` = 48 h.
-- Janela máxima de atraso entre vencimento real e transição para `expirado` ≤ 15 min.
-- Sub-minuto seria custo desnecessário; 1 h aumentaria a janela de inconsistência visível.
--
-- O intervalo NÃO está gravado nesta tabela (scheduled_job não tem coluna de intervalo);
-- é configurado em lib/scheduler/runner.ts · rotinasPadrao() · automation_plan_expire.intervalMs.
-- Esta migration é idempotente: ON CONFLICT DO NOTHING preserva o estado caso o job já exista.

INSERT INTO scheduled_job (name)
VALUES ('automation_plan_expire')
ON CONFLICT (name) DO NOTHING;
