# Ciclo gestão dedicada IOS-XE CML — integração (2026-09-22)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 |
| gate | `SC-CML-IOSXE-R` / Day-0 gestão dedicada |
| cenario | **1** (`SAFE_TO_IMPLEMENT` → apply → sessões RO → cleanup) |
| resultado | **PASS** |
| push | **não** |

## Declaração

```text
Autorizadas: .82 · .85 (lab)
Proibidas: produção · Internet · cliente · System Bridge como mgmt nó · F2 produto · LAN 192.168.2 como mgmt nó
```

## Agentes

| Agente | Veredito / entrega |
|--------|-------------------|
| A | **SAFE_TO_IMPLEMENT** — CIDR sem conflito; EC em bridge dedicada |
| B | Day-0 aplicado (EC + L3 + link) |
| C | NIC `.82` + allowlist temp `/32:22` (apply + remove) |
| D | HI confirm · validate `success` · discovery `partial=false` |
| E | 0 bloqueador · 0 alto · cleanup confirmado · gates fatia OK |

## O que foi feito

- Bridge/VLAN dedicada + NIC `.82` + External Connector + Day-0 IPv4
- Allowlist live temporária + cadastro device + pin SSH + validate/discovery
- Cleanup allowlist + env vazia + recreate web/worker

## O que **não** foi feito

- F2 / escrita produto no nó além do Day-0 lab gated
- Uso de NAT/System Bridge/LAN admin como caminho de gestão do nó
- Push remoto

## Artefatos

- `docs/ops/evidence/cml-iosxe-mgmt-network-agente-a-20260922.md`
- `docs/ops/evidence/cml-iosxe-mgmt-network-agente-e-20260922.md`
- `docs/ops/evidence/cml-iosxe-day0-management-20260922.md`
- `docs/ops/evidence/b038-f1-cml-iosxe-20260922.md`
- `docs/runbooks/cml-iosxe-day0-management-network.md`
- `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md`
- `deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh`

## Gates (fatia)

| Gate | Resultado |
|------|-----------|
| `pytest tests/test_iosxe.py --no-cov` | 15 passed |
| `vitest` `f1-readiness.spec.ts` | 16 passed |
| allowlist `selftest` / `status` pós-cleanup | OK · tags 0 · `iptables_touched=false` (selftest) |
| health `/api/health` pós-recreate | 200 |

## Cleanup

`allowlist_status=removed` · `cleanup_confirmed=sim` · `DEVICE_INSTALLATION_ALLOWLIST` vazia.
