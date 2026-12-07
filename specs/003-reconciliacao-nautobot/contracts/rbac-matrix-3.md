# Matriz de permissão — Incremento 3A

Extensão de [packages/contracts/rbac-matrix.md](../../../packages/contracts/rbac-matrix.md).
Célula ausente = negação por padrão (ADR-0009).

| Ação | admin_plataforma | gestor | engenheiro | analista_noc | leitor |
|---|---|---|---|---|---|
| `connector.sync` — dispara sync read-only; consome credencial e alcança Nautobot | ✔ | — | ✔ | — | — |
| `sync.read` — histórico e status de execuções, itens e conflitos | ✔ | ✔ | ✔ | — | — |
| `device.reconcile` — reconcilia atributos estruturais (operação de domínio) | ✔ | — | ✔ | — | — |
| `device.promote` — confirma promoção Nautobot sobre local | ✔ | — | ✔ | — | — |
| `reconciliation.candidate.resolve` — resolve candidato IP+site | ✔ | — | ✔ | ✔ | — |

## Notas

- `connector.sync` separada de `connector.read` — mesma razão de `connector.check`: dispara ação que
  consome credencial e alcança sistema externo.
- `sync.read` acompanha `connector.read` para perfis de acompanhamento (gestor vê resumo; não dispara).
- `device.promote` separada de `device.update` — decisão estrutural com Nautobot canônico; não é edição
  declarativa cotidiana.
- `device.reconcile` é ação de domínio usada internamente na promoção/vínculo; exposta na matriz para
  testes e rastreabilidade.
- `reconciliation.candidate.resolve` inclui Analista NOC — decisão operacional de vínculo ambíguo.
- `credential.reveal` continua inexistente para todos os perfis.
- Escrita no Nautobot: **nenhuma ação** — fora do produto no 3A.

## Rotas publicadas ↔ ações

| Rota | Ação |
|---|---|
| `POST /api/connectors/{id}/sync` | `connector.sync` |
| `GET /api/connectors/{id}/sync` | `sync.read` |
| `GET /api/sync-runs` | `sync.read` |
| `POST /api/devices/{id}/promote` | `device.promote` |
| `GET /api/reconciliation/candidates` | `sync.read` |
| `POST /api/reconciliation/candidates/{id}/resolve` | `reconciliation.candidate.resolve` |
