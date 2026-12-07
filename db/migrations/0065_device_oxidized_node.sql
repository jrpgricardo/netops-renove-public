-- 0065 · Vínculo explícito dispositivo ↔ nó Oxidized (Incremento 0051).
--
-- Não associa por hostname nem por IP. Ausência de linha não significa
-- ausência de backup. A configuração coletada não é persistida aqui.

ALTER TABLE device
  ADD CONSTRAINT device_id_por_escopo UNIQUE (id, org_id, environment_id);

ALTER TABLE connector
  ADD CONSTRAINT connector_id_por_escopo UNIQUE (id, org_id, environment_id);

CREATE TABLE device_oxidized_node (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organization(id),
  environment_id  uuid NOT NULL REFERENCES environment(id),
  device_id       uuid NOT NULL,
  connector_id    uuid NOT NULL,
  node_name       text NOT NULL,
  node_group      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_oxidized_node_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id),
  CONSTRAINT device_oxidized_node_conector
    FOREIGN KEY (connector_id, org_id, environment_id)
    REFERENCES connector (id, org_id, environment_id),
  CONSTRAINT device_oxidized_node_nome_valido
    CHECK (
      char_length(node_name) BETWEEN 1 AND 128
      AND node_name !~ '/'
      AND node_name !~ '\.\.'
      AND node_name !~ '[[:space:]]'
    ),
  CONSTRAINT device_oxidized_node_grupo_valido
    CHECK (
      node_group IS NULL
      OR (
        char_length(node_group) BETWEEN 1 AND 128
        AND node_group !~ '\.\.'
        AND node_group !~ '^/'
      )
    )
);

CREATE UNIQUE INDEX device_oxidized_node_um_por_dispositivo
  ON device_oxidized_node (device_id);

ALTER TABLE device_oxidized_node ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_oxidized_node FORCE ROW LEVEL SECURITY;

CREATE POLICY device_oxidized_node_scope ON device_oxidized_node
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

COMMENT ON TABLE device_oxidized_node IS
  'Vínculo explícito com um nó Oxidized. Não guarda configuração.';

GRANT SELECT, INSERT, UPDATE, DELETE ON device_oxidized_node TO netops_app;
ALTER TABLE device_oxidized_node OWNER TO netops_owner;
