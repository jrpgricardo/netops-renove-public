-- 0020 · Rotina de vigilância do vencimento de certificado (T213, FR-034).
--
-- A 0017 registrou `alert_drain` e `webhook_retry`. `cert_expiry` nasce agora,
-- com a tarefa de convergência que ligou `lib/identity/cert-expiry.ts` — que
-- existia, tinha teste e não tinha chamador — ao agendador.
--
-- Rotina no código sem linha aqui NUNCA roda: o laço visita o que a tabela
-- registra. É a assimetria que o teste `rotinasPadrao` guarda, comparando as
-- duas listas.

INSERT INTO scheduled_job (name)
VALUES ('cert_expiry')
ON CONFLICT (name) DO NOTHING;
