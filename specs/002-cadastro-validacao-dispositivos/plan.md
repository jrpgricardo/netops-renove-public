# Implementation Plan: Cadastro e Validação de Dispositivos (Incremento 2)

**Branch**: `002-cadastro-validacao-dispositivos` · **Data**: 2026-08-31 · **Spec**: [spec.md](./spec.md)

**Entrada**: cadastro manual pendente de reconciliação; validação somente-leitura multivendor; descoberta
inicial; allowlist por tenant em três camadas; claim com `jti` e Redis.

## Summary

O Incremento 2 substitui a planilha de inventário por registro estruturado isolado por ambiente, com
conectividade **comprovada** antes de confiar em qualquer dado. A superfície é exclusivamente de
**leitura** — sem escrita em equipamento, sem sync Nautobot (Incremento 3), sem revalidação automática.

Consome 1A.1 + 1A.2 + 1B sem reconstruir. Constrói o que o Incremento 1 adiou de propósito: allowlist
por tenant, validação real no worker, descoberta, idempotência com Redis.

### Faseamento de fabricantes (aprovado)

| Fase | Fabricantes | Escopo |
|---|---|---|
| **A** | Cisco IOS-XE, FortiOS | Implementação, simuladores, validação VM, merge |
| **B** | Juniper Junos, MikroTik RouterOS | Parsers e simuladores; SC-004 no piloto |

Catálogo, contratos e modelo **declaram os quatro** desde o início.

## Decisões aprovadas (2026-08-31)

| Tema | Decisão |
|---|---|
| Allowlist | Três camadas (ADR-0020): host CIDR/porta → `authorized_destination` por tenant → fixação IP resolvido |
| Redis | Quinto serviço Compose; `jti`, lock por device, falha fechada (ADR-0006 ativada) |
| Segredo | Segunda exceção em `lib/devices/secret-bridge.ts` (ADR-0019) |
| SC-004 | Gate de piloto com equipamento real; simuladores cobrem CI |
| B-005 | Fora deste incremento |
| Credencial compartilhada | Permitida; contagem antes de rotacionar |
| Veredito | Invalida em rotação/revogação/troca/desvínculo, inclusive falha |
| UX | `not_validated` ≠ `validation_required` — rótulos distintos |

## Technical Context

**Linguagem**: TypeScript 5.9 / Node 22; Python 3.12 no worker.
**Novos componentes**: Redis (persistência habilitada); simuladores multivendor em Compose.
**Armazenamento**: PostgreSQL — `device`, `validation_attempt`, `discovery_result`, `authorized_destination`, catálogo seed.
**Fronteira worker**: `probe-v3.yaml` — `/v3/validations`, `/v3/discovery`.
**Testes**: Vitest + Testcontainers; pytest; simuladores contêiner; VM para e2e e isolamento egress SSH.
**Desempenho**: 30 s veredito (SC-003); timeout configurável por ambiente (herdar padrão 1B: 5000 ms, ajustável).

## Constitution Check

| Princípio | Como o incremento respeita |
|---|---|
| **I · Segurança** | Emenda ADR-0019; três camadas allowlist; sanitização na origem (R9) |
| **II · Multitenant** | RLS em todas as entidades; credencial mesmo ambiente |
| **III · Auditoria** | Tentativas e resoluções sanitizadas; transação compartilhada |
| **IV · Desacoplamento** | Parsers por vendor no worker; contratos versionados |
| **V · Humano no circuito** | Validação só sob demanda humana |
| **VI · Observabilidade** | Métricas por dispositivo; Redis indisponível visível |
| **VII · UI NOC** | Rótulos textuais; `axe` nas telas novas |
| **Qualidade** | Piso 90% em `lib/devices` e `apps/worker/devices` |

## ADRs deste incremento

- **ADR-0006** (atualizada) — Redis ativado
- **ADR-0019** — Segredo para validação de dispositivo
- **ADR-0020** — Allowlist três camadas
- **ADR-0021** — Estados de validação

## Project Structure

```
apps/web/lib/devices/
  registry.ts           CRUD device (FR-001–007)
  allowlist-eval.ts     camada 2 — avaliação tenant
  secret-bridge.ts      ADR-0019
  validate.ts           orquestra validação + claim + jti
  discovery.ts          pós-sucesso, divergências
  states.ts             rótulos UX (ADR-0021)
apps/web/lib/destinations/
  manage.ts             CRUD authorized_destination
apps/web/app/api/devices/
  route.ts
  [id]/validate/route.ts
  [id]/discovery/route.ts
  [id]/adopt/route.ts
apps/web/app/api/authorized-destinations/route.ts
apps/worker/netops_worker/devices/
  validate.py           SSH/API read-only
  discover.py
  classify.py           ADR-0021
  sanitize.py
  vendors/              iosxe.py, fortios.py, junos.py, routeros.py
db/migrations/0022_devices.sql
db/migrations/0023_authorized_destinations.sql
db/migrations/0024_device_catalog_seed.sql
deploy/compose/redis/
deploy/compose/tests/simuladores/devices/
specs/002-cadastro-validacao-dispositivos/contracts/
```

## Fases de entrega

Ver [tasks.md](./tasks.md) — T401–T470 em oito blocos + convergência.

## Riscos

1. **Redis como quinto componente** — backup e monitoração entram no runbook.
2. **Allowlist dupla operacional** — tenant vs host; divergência gera falso indisponível.
3. **SC-004 depende da Renove** — não bloqueia merge; registrar no piloto.
4. **B-017 / B-019** — VM utilizável para dev; promoção e bridge de dados são backlog.

## Gates (além dos do CLAUDE.md)

| Gate | Comando |
|---|---|
| Dispositivos e2e VM | `deploy/compose/tests/validar-dispositivo-2.sh` |
| Isolamento egress SSH | extensão de `deploy/host-firewall/tests/test_isolation.sh` |
