# API delta — Devices Inc 2 + F1 CML / IOS-XE (SC-CML-R)

**Status**: Especificação formal (W0) · **Data**: 2026-09-20  
**Base**: contratos Incremento 2 (dispositivos / validate / host identity)  
**Gate**: **SC-CML-R**

Este documento **não** republica o OpenAPI completo. Declara o delta semântico do F1 CML.
**Sem rotas HTTP novas** neste incremento de leitura.

---

## Sem rotas novas

SC-CML-R reutiliza o circuito Inc 2 já publicado:

- Cadastro / leitura de device e credencial  
- `device.validate` (probe RO)  
- `device.host_identity.confirm`  
- Destinos / allowlist tenant (ADR-0020) — apply **fora** do default F1  

Nenhuma extensão OpenAPI obrigatória para W0. Se uma wave futura introduzir rota dedicada
(ex. inventário CML Product API via plataforma), **obrigatório** publicar OpenAPI **e** célula
na matriz **antes** do merge — senão a rota nasce morta.

---

## Superfícies por sub-alvo (semântica)

| Sub-alvo | Superfície | Auth | Worker / nota |
|----------|------------|------|---------------|
| Controller CML | Product API CML (`/api/v0/…`) | JWT via `authenticate` | `apps/worker/netops_worker/devices/cml.py` (+ `cml_client`) — **somente GET**; inventário humano RO complementa se API parcial |
| Nó IOS-XE | SSH | `ssh_password` / `ssh_key` | `apps/worker/netops_worker/devices/iosxe.py` — `show version` RO; **≠** JWT controller; design: `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md` |

`api_token` no nó IOS-XE → `method_incompatible` (catálogo Inc 2).

---

## Códigos / estados (reuso — sem enum novo obrigatório)

| Situação | Comportamento esperado |
|----------|------------------------|
| Fingerprint ausente / divergente | Fail-closed · `host_identity_pending` / untrusted — sem TOFU |
| Credencial RO ausente | `credential_pending` — sessão RO **bloqueada até alias** |
| Método incompatível | Recusa estável (catálogo) |
| Mutação CML observada | Abortar gate · `mutation_observed` ≠ `não` |

Novos códigos HTTP **só** se implementação introduzir rota/resposta nova — aí entram no
OpenAPI publicado + matriz.

---

## Fora deste delta

- Execute AWX / SC-119 / planos de escrita (F2) / AWX hardware  
- Playbooks `lab_iosxe_vlan` / simulador HTTP VLAN como caminho SC-CML-R  
- SC-FTG-R (ver incremento **0047**)  
- SC-134 / SC-134-R (RouterOS)  
- Schema SQL / `lab_class` novo (salvo ADR/migração futura aprovada)  
- Connector write IOS-XE / mutação CML
