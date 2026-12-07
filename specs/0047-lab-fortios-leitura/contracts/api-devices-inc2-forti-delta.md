# API delta — Devices Inc 2 + F1 FortiOS (SC-FTG-R)

**Status**: Especificação formal (W0) · **Data**: 2026-09-20  
**Base**: contratos Incremento 2 (dispositivos / validate / host identity)  
**Gate**: **SC-FTG-R**

Este documento **não** republica o OpenAPI completo. Declara o delta semântico do F1 Forti.
**Sem rotas HTTP novas** neste incremento de leitura.

---

## Sem rotas novas

SC-FTG-R reutiliza o circuito Inc 2:

- Cadastro / leitura de device e credencial  
- `device.validate`  
- `device.host_identity.confirm`  
- Destinos / allowlist tenant (ADR-0020) — apply **fora** do default F1  

Se wave futura introduzir rota dedicada Forti além do Inc 2, publicar OpenAPI **e** célula
na matriz **antes** do merge.

---

## Superfície oficial F1

| Item | Valor |
|------|-------|
| Worker | `apps/worker/netops_worker/devices/fortios.py` |
| Método preferido | `api_token` (D-F-05) |
| Transporte | `GET https://{host}:{port}/api/v2/monitor/system/status` |
| Header | Bearer via secret-bridge — **nunca** em log/evidência |
| Identidade | TLS SHA-256 DER pinado |
| Discovery | Campos sanitizados (`hostname`, `model`, `version`, …) |

SSH admin Forti (se existir no módulo) **não** é o preferido F1; SSH `ubuntu@` à `.86`
**não existe** (appliance) — abort documental.

---

## Códigos / estados (reuso)

| Situação | Comportamento esperado |
|----------|------------------------|
| TLS untrusted / divergente | Fail-closed — sem TOFU |
| Alias RO ausente | `credential_pending` — sessão **bloqueada até alias** |
| Token WRITE no alias RO | Abort · política RO |
| Mutação config/policy | Abort gate |

Novos códigos HTTP só com rota/resposta nova + OpenAPI + matriz.

---

## Fora deste delta

- F2 policy write / SC-119  
- SC-CML-R (0046)  
- SC-134 / SC-134-R  
- Schema SQL / VDOM inventário como contrato HTTP
