-- 0046 · RouterOS REST: https_basic (HTTP Basic Auth) — B-034.
--
-- A documentação oficial MikroTik autentica REST com Basic Auth
-- (usuário/senha de console), não Bearer/api_token.
--
-- - Amplia CHECKs de auth_method / platform.auth_methods com https_basic
-- - Catálogo RouterOS: remove api_token; adiciona https_basic; porta 443
-- - Não contém IP/hostname/credencial de bancada

-- credential.auth_method
ALTER TABLE credential DROP CONSTRAINT IF EXISTS credential_auth_method_check;
ALTER TABLE credential
  ADD CONSTRAINT credential_auth_method_check
  CHECK (auth_method IN ('ssh_password', 'ssh_key', 'api_token', 'https_basic'));

-- platform.auth_methods array containment
ALTER TABLE platform DROP CONSTRAINT IF EXISTS platform_auth_methods_check;
ALTER TABLE platform
  ADD CONSTRAINT platform_auth_methods_check
  CHECK (auth_methods <@ ARRAY[
    'ssh_password', 'ssh_key', 'api_token', 'https_basic'
  ]::text[]);

UPDATE platform
   SET auth_methods = ARRAY['ssh_password', 'ssh_key', 'https_basic']::text[],
       default_port = 443,
       catalog_version = catalog_version + 1
 WHERE id = 'routeros'
   AND vendor_id = 'mikrotik';

COMMENT ON COLUMN platform.auth_methods IS
  'Métodos aceitos no cadastro; RouterOS REST usa https_basic (Basic Auth), não api_token/Bearer.';
