# T1286 — AWX API cross-VM live (sem tunnel SSH) — 2026-09-19

**Resultado:** `pass`  
**VMs:** `lab-a` (`.82`) → `netops-e2e-lab` (`.81`)  
**Escopo:** camada `netops-sc134-awx:*` apenas (sem egress RB5009)

| Item | Resultado |
|------|-----------|
| apply `.82` DOCKER-USER `/32:18500` | pass |
| apply `.81` DNAT→`127.0.0.1:18500` + INPUT | pass |
| `route_localnet` temporário na `.81` | apply=1 · remove restaura 0 |
| host `.82` → underlay `.81:18500` ping | HTTP 401 (API up; sem token) |
| `compose-web-1` → `AWX_BASE_URL` ping | HTTP 401 |
| `compose-web-1` ping autenticado | HTTP **200** |
| tunnel SSH | **não** usado |
| publish 3443 / AWX `0.0.0.0` | ausente |
| trap remove + tags | `.82=0` · `.81=0` |

**Ops:** `AWX_BASE_URL` do web apontado para underlay `.81:18500` (antes apontava `.82` por legado de tunnel).

**Script:** `deploy/host-firewall/sc134-awx-api-cross-vm.sh` (+ fix `route_localnet`).
