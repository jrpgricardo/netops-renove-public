# Evidência — T1265 gate sessão escrita SC-134 (código)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-18 |
| gate_id | T1265 |
| resultado | pass (código + unit/contract; migração aplicada em `.82`) |
| auth_pm | D-C-01/02/07 **Autorizados (lab)** — Autonomia de Laboratório; T1265 é gate de código |

| vm | lab-a |
| migration | `0048_automation_sc134_write_session.sql` (+ `0047` sod_policy coluna) |
| discriminator | `lab_routeros_vlan` ∧ `inventory_name` ≠ `sim-routeros-vlan` |
| http | `409 sessao_escrita_nao_autorizada` |
| rotas | `GET/POST /api/automacao/sc134-write-sessions`, `POST .../revogar` (RBAC `automation.window.*`) |

## Gates executados (`.82`)

- typecheck OK  
- lint OK  
- unit 704 OK (incl. T1265)  
- contract 316 OK  
- gitleaks OK  

## Não inclui

I/O RB5009, launch AWX, allowlist apply, 3+1, segredos, IP de bancada.

## Próximo

Fase 2 pré-voo (sem I/O até auth): backup offline (console) → WRITE offline (origem `.81`) →
OpenBao UI `.82` → allowlist **dual** `.82`+`.81` `/32:443` + callback `.81`:3443 → sessão API
T1265 → 3+1 launches só `.81`. Trap sucesso/falha/interrupt nas duas VMs.
