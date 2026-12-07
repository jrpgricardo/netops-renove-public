# Matriz de permissão — Incremento 2

Extensão de [packages/contracts/rbac-matrix.md](../../../packages/contracts/rbac-matrix.md).
Célula ausente = negação por padrão (ADR-0009).

| Ação | admin_plataforma | gestor | engenheiro | analista_noc | leitor |
|---|---|---|---|---|---|
| `destination.read` — lista e avalia cobertura | ✔ | ✔ | ✔ | ✔ | — |
| `destination.manage` — CRUD allowlist por ambiente | ✔ | — | — | — | — |
| `device.read` — lista, busca, descoberta normalizada | ✔ | ✔ | ✔ | ✔ | ✔ |
| `device.create` — cadastro manual | ✔ | — | ✔ | ✔ | — |
| `device.update` — edita declarados, adota descoberto | ✔ | — | ✔ | ✔ | — |
| `device.archive` — arquiva | ✔ | — | ✔ | — | — |
| `device.validate` — dispara validação; consome credencial e alcança equipamento | ✔ | — | ✔ | ✔ | — |
| `device.raw_output.read` — saída bruta redigida | ✔ | — | ✔ | — | — |
| `device.host_identity.confirm` — aceita fingerprint observado; nunca TOFU | ✔ | — | ✔ | ✔ | — |

## Notas

- `device.validate` separada de `device.read` — mesma razão de `connector.check`.
- `device.host_identity.confirm` separada de `device.validate` e `device.update` — aceitar
  identidade observada é decisão de confiança explícita (ADR-0021 / FR-013).
- `destination.manage` separada de `org.update` — decide para onde a plataforma pode conectar.
- `credential.reveal` continua inexistente para todos os perfis.
- Rotação: `credential.rotate` existente; novo endpoint `rotation-impact` usa mesma permissão.

## Rotas publicadas ↔ ações

| Rota | Ação |
|---|---|
| `GET/POST/PUT/DELETE /api/authorized-destinations` | `destination.read` / `destination.manage` |
| `POST /api/authorized-destinations/evaluate` | `destination.read` |
| `GET/POST /api/devices` | `device.read` / `device.create` |
| `PUT/POST /api/devices/{id}` | `device.update` / `device.archive` |
| `POST /api/devices/{id}/validate` | `device.validate` |
| `GET/POST /api/devices/{id}/confirm-host-identity` | `device.read` / `device.host_identity.confirm` |
| `GET /api/devices/{id}/discovery` | `device.read` |
| `GET /api/devices/{id}/discovery/raw` | `device.raw_output.read` |
| `POST /api/devices/{id}/adopt` | `device.update` |
| `GET /api/credentials/{id}/rotation-impact` | `credential.rotate` |
