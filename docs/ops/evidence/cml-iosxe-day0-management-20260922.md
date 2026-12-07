# CML IOS-XE — Day-0 gestão (2026-09-22)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 |
| gate_relacionado | `SC-CML-IOSXE-R` |
| resultado | **APPLIED** (após `SAFE_TO_IMPLEMENT`) |
| runbook_day0 | `docs/runbooks/cml-iosxe-day0-management-network.md` |
| plano_cidr | `172.20.85.0/24` · `.82`=.2 · nó Eth0/0=.10 |
| bridge | dedicada lab (`vmbr85` / CML `bridge85`) — **não** NAT/`virbr0` · **não** System Bridge · **não** LAN `10.0.2.0/24` |
| escrita_no_nó | Day-0 L3 mínimo (gestão) — **fora** incremento F2 produto |
| vm_netops | `lab-a` |
| lab_vm | `netops-cml-free` |
| nó_lógico | `iosxe-ro` |
| node_definition | `iol-xe` |
| push | **não** |

## Declaração

```text
Autorizadas: .82 · .85 (lab)
Proibidas: produção · Internet · cliente · System Bridge como mgmt · F2 produto
```

## Aplicado

| Item | Estado |
|------|--------|
| Bridge isolada Proxmox + NIC `.82` | OK |
| External Connector CML + populate interfaces | OK |
| Link EC ↔ `iosxe-ro` Eth0/0 | OK |
| IPv4 Day-0 no nó | OK |
| Reachability L2/L3 + TCP 22 | OK |
| F2 | **não** |

## Sucessor

Sessão SC-CML-IOSXE-R: ver `b038-f1-cml-iosxe-20260922.md` (**PASS** + cleanup).
