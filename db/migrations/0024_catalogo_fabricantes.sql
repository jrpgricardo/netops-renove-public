-- 0024 · Catálogo global de fabricantes e plataformas (Incremento 2, T415).
-- Sem RLS: global à instalação; a UI não expõe uso entre organizações.

CREATE TABLE vendor (
  id              text PRIMARY KEY,
  name            text NOT NULL,
  catalog_version integer NOT NULL DEFAULT 1
);

CREATE TABLE platform (
  id                   text PRIMARY KEY,
  vendor_id            text NOT NULL REFERENCES vendor(id),
  device_type          text NOT NULL,
  auth_methods         text[] NOT NULL,
  discovery_profile    text NOT NULL,
  implementation_phase text NOT NULL CHECK (implementation_phase IN ('A', 'B')),
  default_port         integer NOT NULL DEFAULT 22,
  catalog_version      integer NOT NULL DEFAULT 1,
  CHECK (auth_methods <@ ARRAY['ssh_password', 'ssh_key', 'api_token']::text[])
);

INSERT INTO vendor (id, name) VALUES
  ('cisco', 'Cisco'),
  ('fortinet', 'Fortinet'),
  ('juniper', 'Juniper'),
  ('mikrotik', 'MikroTik');

INSERT INTO platform (id, vendor_id, device_type, auth_methods, discovery_profile, implementation_phase, default_port) VALUES
  ('ios-xe', 'cisco', 'router', ARRAY['ssh_password', 'ssh_key'], 'iosxe', 'A', 22),
  ('fortios', 'fortinet', 'firewall', ARRAY['ssh_password', 'ssh_key', 'api_token'], 'fortios', 'A', 443),
  ('junos', 'juniper', 'router', ARRAY['ssh_password', 'ssh_key'], 'junos', 'B', 22),
  ('routeros', 'mikrotik', 'router', ARRAY['ssh_password', 'ssh_key', 'api_token'], 'routeros', 'B', 443);

COMMENT ON TABLE vendor IS 'Catálogo global versionado — Incremento 2 (FR-002).';
COMMENT ON TABLE platform IS 'Plataformas suportadas; Fase A/B define implementação worker.';

GRANT SELECT ON vendor, platform TO netops_app;

ALTER TABLE vendor   OWNER TO netops_owner;
ALTER TABLE platform OWNER TO netops_owner;
