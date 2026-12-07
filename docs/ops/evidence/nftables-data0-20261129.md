# nftables data0 (B-019 / T760–T763) — 20261129

Evidência **sanitizada**. Sem dump de ruleset completo nem IPs de bancada além da topologia lab oficial.

| Campo | Valor |
|---|---|
| data_utc | 20261129T1715Z |
| ambiente | lab-a `10.0.2.82` · bridges `netops-data0` / `netops-edge0` |
| apply | `sudo deploy/host-firewall/apply.sh` → OK (inclui `host-data-established` + `host-data-sem-acesso`) |
| T763 SSH data0 | `EHOSTUNREACH` a `10.240.0.1:22` a partir de `web` (não `CONECTOU`) |
| T763 SSH edge0 | `EHOSTUNREACH` a `172.31.241.1:22` a partir de `web` |
| T761 regressão PG | `web` → `postgres:5432` = `CONECTOU` |
| health | `GET /api/health` → HTTP 200 |
| notas | Confirmação PM nesta sessão (Autonomia de Lab). Allowlist de conector vazia (0 destinos). |

Assinatura humana: **descartado — projeto interno**
