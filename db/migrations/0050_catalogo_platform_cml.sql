-- 0050 · Catálogo: plataforma CML controller (F1 leitura RO).
-- Distinto de ios-xe (nó simulado): o alvo é o controller HTTPS Product API.

INSERT INTO platform (
  id,
  vendor_id,
  device_type,
  auth_methods,
  discovery_profile,
  implementation_phase,
  default_port
) VALUES (
  'cml',
  'cisco',
  'controller',
  ARRAY['api_token']::text[],
  'cml',
  'A',
  443
)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE platform IS
  'Plataformas suportadas; Fase A/B define implementação worker. cml = controller Product API (≠ ios-xe).';
