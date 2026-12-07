-- 0075 · T634 feedback do Copiloto (thumbs + correção textual).
-- Sem mutação de equipamento; sem segredo.

CREATE TABLE copilot_feedback (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  conversation_id  uuid NOT NULL REFERENCES copilot_conversation(id),
  message_id       uuid NOT NULL REFERENCES copilot_message(id),
  user_id          uuid NOT NULL REFERENCES app_user(id),
  rating           text NOT NULL CHECK (rating IN ('util', 'nao_util')),
  note             text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE INDEX copilot_feedback_por_conversa
  ON copilot_feedback (conversation_id, created_at DESC);

ALTER TABLE copilot_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE copilot_feedback FORCE ROW LEVEL SECURITY;

CREATE POLICY copilot_feedback_scope ON copilot_feedback
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT, UPDATE ON copilot_feedback TO netops_app;
ALTER TABLE copilot_feedback OWNER TO netops_owner;

COMMENT ON TABLE copilot_feedback IS
  'T634 · avaliação humana da resposta do Copiloto; sem execução.';
