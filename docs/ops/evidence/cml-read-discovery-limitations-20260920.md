# Limitações — CML controller RO (F1 harden)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| branch | `feature/cml-f1-read-hardening` |
| resultado | `prep` (sem autenticação em `.85`) |

## Entregue

- Adapter `cml_client` + validador `cml` (platform_id `cml`) — **somente GET**
- Catálogo DB `0050_catalogo_platform_cml.sql` + capabilities worker `/v3/capabilities`
- Anti-TOFU: `host_identity_pending` sem pin; `host_identity_untrusted` se diverge
- Discovery sanitizada: version/ready/features; `labs_visible_count` só com JWT e formato conhecido
- Máquina de estados: auth_failure, insufficient_authorization, unreachable, timeout,
  tls_or_cert_error, protocol_unavailable, method_incompatible, success
- Fixtures sintéticas (público, parcial, inesperado, JWT 401/403, TLS diverge) via httpx mock

## Ainda exige sessão autenticada futura (RO)

- Alias JWT RO no OpenBao + destino tenant / cadastro device `platform_id=cml`
- Confirm fingerprint TLS do controller (anti-TOFU explícito)
- Allowlist mínima temporária + trap (não nesta rodada)
- Probe real contra controller `.85` (esta rodada: zero I/O autenticado)
- Nós IOS-XE: plataforma `ios-xe` separada — **não** misturar com controller

## Proibido neste stub

Segredos, JWT, IP de bancada, dumps de labs, mutação create/start/stop/edit.
