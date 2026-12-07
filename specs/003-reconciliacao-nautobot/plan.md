# Implementation Plan: Reconciliação com Nautobot (Incremento 3A)

**Branch**: `003-reconciliacao-nautobot` · **Data**: 2026-09-01 · **Spec**: [spec.md](./spec.md)

**Entrada**: sync read-only Nautobot; upsert por `nautobot_external_id`; match serial; candidatos
IP+site; promoção com Nautobot canônico; auditoria lote + individual.

## Summary

O Incremento 3A conecta o inventário estrutural canônico (Nautobot) ao registro NetOps iniciado no
Incremento 2, **sem escrita remota** e **sem alterar** o ciclo de validação (ADR-0021). A web
orquestra; o worker lê paginado; a aplicação persiste com RLS e trilha fail-closed.

### Escopo 3A vs 3B

| 3A (este plano) | 3B (futuro) |
|---|---|
| Dispositivos + metadados mínimos | Interfaces, IPAM, relacionamentos |
| GET Nautobot | Escrita remota (se aprovada) |
| Sync sob demanda | Sync agendado (se aprovado) |

## Decisões aprovadas (2026-09-01)

| Tema | Decisão |
|---|---|
| Fonte canônica | Nautobot para estrutura; NetOps para validação/credencial |
| Match automático | Serial apenas; IP+site → candidato humano |
| Auditoria sync | Lote start/finish; conflitos/promoção/falhas individuais |
| Secret bridge | `purpose=sync` no bridge existente (ADR-0022) |
| validation_state | Promoção **não** revalida automaticamente (ADR-0021) |

## Technical Context

**Linguagem**: TypeScript 5.9 / Node 22; Python 3.12 no worker.
**Novos componentes**: cliente Nautobot read-only no worker; entidades `sync_run`, `sync_item`,
`reconciliation_candidate`.
**Armazenamento**: PostgreSQL — extensão `device` (`nautobot_external_id`, `origin`); novas tabelas
com RLS.
**Fronteira worker**: claim com `connector.sync`; GET paginado; sem POST/PUT/PATCH/DELETE Nautobot.
**Testes**: Vitest + Testcontainers; pytest worker; Nautobot lab na VM; isolamento org/ambiente.

## Constitution Check

| Princípio | Como o incremento respeita |
|---|---|
| **I · Segurança** | ADR-0022 estende bridge com `purpose=sync`; sem terceiro caminho |
| **II · Multitenant** | RLS em todas as entidades novas |
| **III · Auditoria** | Lote + individual; transação compartilhada |
| **IV · Desacoplamento** | Worker sem PostgreSQL/OpenBao; contrato versionado |
| **V · Humano no circuito** | Candidatos IP+site exigem confirmação |
| **VI · Observabilidade** | Resumo pós-sync na UI e trilha |
| **Qualidade** | Piso 90% em `lib/connectors` (sync) e módulos worker de sync |

## ADRs deste incremento

- **ADR-0022** — Sync Nautobot somente-leitura; `purpose=sync` no secret-bridge

## Project Structure

```
apps/web/lib/connectors/
  sync.ts                 orquestra sync + claim + auditoria lote
  secret-bridge.ts        emenda purpose=sync (ADR-0022)
apps/web/lib/devices/
  reconcile.ts            match serial, candidatos, promote
apps/web/lib/reconciliation/
  candidates.ts           fila IP+site
apps/web/app/api/connectors/[id]/sync/
apps/web/app/api/devices/[id]/promote/
apps/web/app/api/reconciliation/candidates/
apps/worker/netops_worker/connectors/
  nautobot_sync.py        GET paginado, sanitização
specs/003-reconciliacao-nautobot/contracts/
  product-api-v1-3.yaml
  rbac-matrix-3.md
```

## Fases de entrega

1. **Contratos e ADR** — spec, matriz, OpenAPI, `packages/contracts`
2. **Modelo e migrações** — `sync_run`, `sync_item`, `reconciliation_candidate`, colunas device
3. **Testes primeiro** — isolamento, idempotência, ausência de escrita Nautobot
4. **Implementação sync** — rota, worker, bridge `purpose=sync`
5. **Reconciliação** — match, candidatos, promote
6. **UX e gates VM** — relatório pós-sync, convergência

## Riscos e pendências

- Sync agendado: fora do 3A (decisão aberta no plano de leitura).
- Reversão de promoção: não especificada no 3A.
- B-016 (`netops_owner`): verificar antes dos gates de isolamento Inc 3.
