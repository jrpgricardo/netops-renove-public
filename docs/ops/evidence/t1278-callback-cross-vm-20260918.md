# Evidência T1278 — callback mTLS cross-VM

| campo | valor |
|-------|-------|
| data_utc | 2026-09-18T23:26:56Z |
| resultado | pass |
| origem | awx-lab-api (.81) |
| destino | web:3443 (.82 edge, sem publish host) |
| transporte | DNAT underlay /32 + DOCKER-USER tagged `netops-sc134-cbx:*` |
| mtls | awx-lab client → web server (SAN DNS:web) |
| claim | purpose=awx_callback (Opção A) |
| execution_status_final | sucesso |
| publish_3443 | false |
| cleanup | apply+remove (tags=0) |
| rb5009_io | nenhum |
| write_cred | nenhum |

## Checks

| check | resultado |
|-------|-----------|
| selftest/dry-run script | pass |
| TLS handshake lab→web:3443 | pass |
| POST /api/internal/automacao/awx/callback | pass |
| cleanup tags cbx | pass |
| sem LISTEN 0.0.0.0:3443 | pass |

