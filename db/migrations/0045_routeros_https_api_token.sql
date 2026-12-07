-- 0045 · Catálogo RouterOS: HTTPS REST com api_token (Fase B / SC-134-R).
--
-- Alinha o seed do Incremento 2 ao worker `routeros` (validação via
-- /rest/system/resource com api_token) e à porta HTTPS padrão.
--
-- Não contém IP/hostname/credencial de bancada. Não altera allowlist de host,
-- nftables, OpenBao nem dispositivos existentes além do registro de catálogo.

UPDATE platform
   SET auth_methods = ARRAY['ssh_password', 'ssh_key', 'api_token']::text[],
       default_port = 443,
       catalog_version = catalog_version + 1
 WHERE id = 'routeros'
   AND vendor_id = 'mikrotik';

COMMENT ON COLUMN platform.default_port IS
  'Porta padrão sugerida no cadastro; RouterOS HTTPS REST = 443 (sobrescrevível por dispositivo / NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT na camada de sync).';
