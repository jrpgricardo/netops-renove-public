# Feature Specification: Binding WRITE temporário CML

**Feature Branch**: `0049-cml-write-binding-state-machine`

**Created**: 2026-09-28

**Status**: Implemented

**Input**: Fluxo offline RO→WRITE→RO para F2 CML, sem controller live.

## User Scenarios & Testing

### User Story 1 - Executar com WRITE temporário (Priority: P1)

O device lab CML permanece no alias RO. Uma sessão F2 válida autoriza uma troca temporária para WRITE durante a execução, e o alias RO volta antes do fim da transação.

**Why this priority**: Sem isso o pré-check exige WRITE persistente e o trap recusa exatamente esse estado.

**Independent Test**: `simularCicloCml` com sessão, bind, execução e restore termina em RO e `passou`.

**Acceptance Scenarios**:

1. **Given** alias RO e sessão ativa do device, **When** a execução HW começa, **Then** o bind troca para WRITE e o restore devolve RO.
2. **Given** alias já em WRITE, **When** o bind é pedido, **Then** a resposta é `cml_write_persistente_proibido`.
3. **Given** pré-check fora da janela, **When** o device está em RO, **Then** o pré-check não grava credential e não exige WRITE persistente.

### User Story 2 - Uma sessão e uma transição (Priority: P1)

Não há duas sessões ativas no mesmo device nem duas idas RO→WRITE na mesma sessão.

**Independent Test**: `decidirBindCml` e o índice único da migration 0055.

**Acceptance Scenarios**:

1. **Given** sessão ativa, **When** outra sessão é criada para o mesmo device, **Then** `cml_sessao_ativa_existente`.
2. **Given** a ida já restaurou RO, **When** outra execução pede bind, **Then** `cml_write_transicao_ja_consumida`.
3. **Given** binding em curso, **When** outra correlation pede bind, **Then** `cml_write_correlation_divergente`.

### User Story 3 - Falha não é PASS (Priority: P2)

Falha de execução, rollback ou restore não conclui o ciclo. Restore que falha deixa estado bloqueado. Revogação com WRITE ainda apontado é recusada.

**Independent Test**: passos `executar ok: false`, `restaurar ok: false` e `revogar` com WRITE.

**Acceptance Scenarios**:

1. **Given** execução que falha e restore que volta a RO, **When** o ciclo termina, **Then** `passou` é falso e o alias é RO.
2. **Given** restore que falha, **When** o ciclo para, **Then** o estado é `inconsistente_bloqueado`.
3. **Given** WRITE temporário ainda ativo, **When** a sessão é revogada, **Then** `cml_cleanup_pendente`.

### Edge Cases

- Sessão expirada ou revogada não autoriza bind.
- Rollback WRITE só depois da ida ter restaurado RO.
- Forti, SC-134 e RouterOS não usam esta FSM.

## Requirements

- **FR-001**: O pré-check CML HW não atualiza `device.credential_id`.
- **FR-002**: Execute e rollback HW CML só fazem bind com sessão válida, correlation e device coincidentes.
- **FR-003**: No máximo uma sessão `ativa` por device.
- **FR-004**: Uma transição de execute e, depois dela, uma de rollback, por sessão.
- **FR-005**: Restore RO é obrigatório; falha marca `inconsistente_bloqueado` e não é PASS.
- **FR-006**: Códigos novos entram no enum OpenAPI v3. Nenhum código já emitido é removido.

## Success Criteria

- **SC-001**: A suíte unitária cobre o ciclo feliz e as recusas da FSM sem I/O de controller.
- **SC-002**: O caminho Forti de binding permanece o wrapper próprio.
