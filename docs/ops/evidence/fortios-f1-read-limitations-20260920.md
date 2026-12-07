# Limitações — FortiOS F1 leitura (prep)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| branch | `feature/fortios-f1-read-hardening` |
| resultado | `prep` (sem autenticação em `.86`) |

## Entregue

- Anti-TOFU HTTPS: `host_identity_pending` sem pin; `host_identity_untrusted` se cert rotacionou/diverge (sem HTTP auth)
- Classificação 401/403/404/timeout/unreachable/tls_or_cert_error/protocol_unavailable/method_incompatible
- Parser monitor/status tolerante (`vdom` se presente; `partial` se campos ausentes)
- Sanitização: `Authorization` / `Bearer` nunca no envelope de discovery
- `test_fortios.py` + simulador com modos `401`/`403`/`404`/`500`/`parcial`/`parcial-sem-vdom`/`ok-sem-vdom`/`inesperado`/`nao-json`/`lento`
- Parser sem inventar (tipos compostos / strings vazias → None); ausência estática de write CMDB/policy/NAT

## Ainda exige sessão autenticada futura

- Alias `api_token` RO no OpenBao (cofres em `.82`/`.81` — nunca na appliance)
- Confirm fingerprint TLS
- Allowlist mínima + trap
- Validação live SC-FTG-R

## Proibido neste stub

Token API, dumps VDOM/policy, IP de bancada, PEM.
