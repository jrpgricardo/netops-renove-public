# Feature Specification: Reconciliação com Nautobot (Incremento 3A)

**Feature Branch**: `003-reconciliacao-nautobot`

**Created**: 2026-09-01

**Status**: Proposta — aguardando aprovação formal

**Revisão**: 2026-09-01 — derivada de `docs/validation/inc3-plano-leitura.md` e decisões PM
2026-09-01. Escopo 3A: dispositivos e metadados mínimos (site, plataforma, tags, status).
Interfaces, IPAM e relacionamentos ficam para 3B.

**Input**: "Incremento 3A — Sincronização somente-leitura com Nautobot; reconciliação e promoção de
dispositivos; match automático por serial; candidatos IP+site com confirmação humana; Nautobot como
fonte canônica de inventário estrutural; sem escrita no Nautobot."

## Dependência dos incrementos anteriores

Este incremento **não é implementável isoladamente**. Consome Incremento 1 (1A.1 + 1A.2 + 1B) e
Incremento 2 sem reconstruir: isolamento org/ambiente, RBAC, auditoria fail-closed, conectores com
secret-bridge (ADR-0016), cadastro manual com `origin=manual` e `inventory_state=pending_reconciliation`,
validação e estados ADR-0021.

**Pré-requisito**: Incremento 2 mergeado; gates VM verdes; Nautobot lab read-only na allowlist.

**Artefatos de planejamento**: `plan.md`, `data-model.md`, `tasks.md`, `contracts/`, ADR-0022.

## Visão e source of truth

| Domínio | Fonte canônica |
|---|---|
| Inventário estrutural (dispositivos, site, plataforma, status) | **Nautobot** |
| Validação, credencial, allowlist, vereditos | **NetOps** |
| Vínculo | `nautobot_external_id` + `environment_id` |

Nautobot permanece fonte canônica. **Sem escrita no Nautobot no 3A.**

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sincronizar inventário read-only (Priority: P1)

O Engenheiro dispara sincronização de um conector Nautobot. A web orquestra; o worker faz GET
paginado; a aplicação faz upsert transacional por `nautobot_external_id`. Dispositivos novos nascem
com `origin=nautobot_import`. A operação gera **um evento de lote** na trilha com resumo (importados,
vinculados, conflitos, erros).

**Why this priority**: é a porta de entrada do inventário canônico para a plataforma.

**Independent Test**: disparar sync contra Nautobot lab; confirmar idempotência por
`nautobot_external_id`, ausência de duplicatas, evento de lote auditado e isolamento org/ambiente.

**Acceptance Scenarios**:

1. **Given** conector Nautobot ativo com credencial válida, **When** `POST /api/connectors/{id}/sync`,
   **Then** dispositivos são importados ou atualizados sem duplicar por `nautobot_external_id`.
2. **Given** sync já executado com os mesmos dados, **When** repetido, **Then** resultado idempotente
   (sem duplicatas; contadores estáveis).
3. **Given** falha ao gravar trilha de auditoria, **When** sync tenta persistir, **Then** operação
   reverte (fail-closed).
4. **Given** organização A, **When** consulta sync_run de B, **Then** conjunto vazio / negação sem
   vazamento.

---

### User Story 2 - Match automático e candidatos (Priority: P1)

Após sync, dispositivos locais `origin=manual` podem ser vinculados automaticamente **somente por
serial** idêntico. Combinação **IP + site** gera candidato na fila e exige confirmação humana — nunca
match automático.

**Why this priority**: evita duplicata silenciosa e preserva decisão humana onde a chave é ambígua.

**Independent Test**: cadastro manual com serial igual ao Nautobot → vínculo automático; cadastro só
com IP+site igual → candidato pendente, sem vínculo até resolução.

**Acceptance Scenarios**:

1. **Given** device manual com serial X e registro Nautobot com serial X no ambiente, **When** sync
   roda, **Then** vínculo por `nautobot_external_id` sem duplicata.
2. **Given** device manual com IP+site iguais mas serial ausente ou diferente, **When** sync roda,
   **Then** candidato criado; nenhum vínculo automático.
3. **Given** candidato pendente, **When** operador resolve com `reconciliation.candidate.resolve`,
   **Then** decisão auditada individualmente.

---

### User Story 3 - Promoção e reconciliação estrutural (Priority: P2)

Operador promove atributos estruturais do Nautobot sobre o registro local com confirmação explícita.
Em conflito estrutural, **Nautobot vence**. Promoção **não altera** `validation_state` automaticamente
(ADR-0021).

**Why this priority**: fecha o ciclo iniciado no Incremento 2 (`pending_reconciliation`).

**Independent Test**: promover dispositivo com divergência; confirmar campos estruturais atualizados,
`inventory_state` reconciliado, auditoria individual, `validation_state` inalterado salvo regra
pré-existente do Inc 2.

**Acceptance Scenarios**:

1. **Given** dispositivo com divergência estrutural, **When** `POST /api/devices/{id}/promote`,
   **Then** atributos canônicos do Nautobot prevalecem; evento `device.reconcile` individual.
2. **Given** dispositivo validado, **When** promoção estrutural, **Then** `validation_state` permanece
   conforme ADR-0021 (sem revalidação automática).
3. **Given** Analista NOC sem `device.promote`, **When** tenta promover, **Then** negativa auditada.

---

## Requisitos funcionais

### Sync read-only

- **FR-001**: `POST /api/connectors/{id}/sync` — orquestração web, GET paginado worker, upsert
  transacional.
- **FR-002**: Upsert idempotente por `nautobot_external_id` + `environment_id`.
- **FR-003**: Importados recebem `origin=nautobot_import`; atualizações preservam vínculo existente.
- **FR-004**: Metadados mínimos sincronizados: nome, site, plataforma, tags, status estrutural.
- **FR-005**: Sync **não escreve** no Nautobot; worker usa apenas métodos GET na API Nautobot.

### Match e candidatos

- **FR-006**: Match automático **somente** por serial idêntico (normalizado).
- **FR-007**: IP + site igual gera `reconciliation_candidate` pendente; sem vínculo automático.
- **FR-008**: Resolução de candidato exige permissão `reconciliation.candidate.resolve` e confirmação
  explícita.

### Promoção

- **FR-009**: `POST /api/devices/{id}/promote` — confirmação explícita; Nautobot vence em conflito
  estrutural.
- **FR-010**: Promoção atualiza `inventory_state` para reconciliado quando aplicável; **não** altera
  `validation_state` automaticamente.

### Auditoria

- **FR-011**: `connector.sync.start` / `connector.sync.finish` — **lote** com resumo.
- **FR-012**: `sync.conflict.detected`, `device.reconcile`, falhas — **individuais**.
- **FR-013**: Fail-closed — falha na trilha reverte mutação afetada.

### Consulta

- **FR-014**: `sync.read` — histórico e status de execuções (`sync_run`, itens, conflitos).

## Requisitos de segurança

- **SR-001**: RLS em `sync_run`, `sync_item`, `reconciliation_candidate`, conflitos — par org/ambiente.
- **SR-002**: Secret-bridge existente (ADR-0016) estendido com `purpose=sync` (ADR-0022); sem terceiro
  caminho de leitura.
- **SR-003**: Permissões separadas: `connector.sync` (ação), `sync.read` (leitura), `device.promote`,
  `device.reconcile`, `reconciliation.candidate.resolve`.
- **SR-004**: Isolamento org/ambiente comprovado por testes de mutação e leitura cruzada.

## Limites de escopo (3A)

**Fora deste incremento (3B ou posterior)**:

- Escrita no Nautobot (create/update/delete remoto).
- Interfaces, IPAM, cabos e relacionamentos topológicos.
- Sync agendado (3A: somente sob demanda, salvo decisão futura).
- Reversão automática de promoção.

## Critérios de aceite

1. Sync read-only sem duplicar por `nautobot_external_id`.
2. Match automático só por serial; IP+site exige confirmação.
3. Promoção auditada individualmente; sync auditado em lote + falhas individuais.
4. Sem escrita Nautobot.
5. Isolamento org/ambiente comprovado.
6. Rotas sync/promote/candidatos com contrato + RBAC publicados.
