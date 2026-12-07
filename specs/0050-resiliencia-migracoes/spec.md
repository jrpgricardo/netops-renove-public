# Feature Specification: Resiliência de migrações e recuperação offline

**Feature Branch**: `0050-resiliencia-migracoes`

**Created**: 2026-09-28

**Status**: Implemented

**Input**: Migrations, upgrade e recuperação fail-closed sem I/O live e sem banco persistente das VMs.

## User Scenarios & Testing

### User Story 1 - Aplicar do zero e repetir (Priority: P1)

O migrador oficial aplica todos os arquivos SQL uma vez, registra o SHA-256 e, na segunda execução, não reaplica nada.

**Independent Test**: `tests/integration/migrate-idempotente.spec.ts` em PostgreSQL efêmero `postgres:16-alpine`, papel `netops_boot`.

**Acceptance Scenarios**:

1. **Given** banco vazio, **When** `db/migrate` roda, **Then** o ledger tem uma linha por arquivo e checksum de 64 hex.
2. **Given** ledger completo, **When** `db/migrate` roda de novo, **Then** zero arquivos são reaplicados.
3. **Given** checksum gravado diferente do arquivo, **When** `db/migrate` roda, **Then** o processo termina com erro e o SQL não é reexecutado.

### User Story 2 - Upgrade 0054 → 0055 (Priority: P1)

Um banco que já tem o catálogo e a sessão F2 CML recebe só a 0055. A coluna `binding_state` nasce com default `nenhum`.

**Independent Test**: o mesmo spec, banco `netops_up`, diretório parcial sem a 0055 e depois o diretório completo.

**Acceptance Scenarios**:

1. **Given** migrações até 0054, **When** a coluna é consultada, **Then** ela não existe.
2. **Given** esse banco, **When** o migrador oficial roda no diretório completo, **Then** só a 0055 é aplicada e o default é `nenhum`.

### User Story 3 - Cofre sem valor (Priority: P2)

Metadado de credencial sem resposta utilizável do cofre não vira referência apta.

**Independent Test**: `tests/unit/vault-client.spec.ts`, `checkReference` com fetch injetado. Sem OpenBao operacional.

**Acceptance Scenarios**:

1. **Given** rede fora, HTTP 503 ou corpo que não é JSON, **When** a referência é consultada, **Then** o desfecho é `cofre_indisponivel`.
2. **Given** versão destruída ou ausente, **When** a referência é consultada, **Then** o desfecho é `referencia_inexistente`.

## Requirements

- **FR-001**: O ledger guarda `conteudo_sha256` do arquivo aplicado.
- **FR-002**: Divergência de checksum aborta sem reexecutar SQL histórico.
- **FR-003**: Linha antiga sem checksum é selada uma vez com o arquivo atual.
- **FR-004**: Prefixos numéricos duplicados abortam antes de aplicar.
- **FR-005**: A imagem web falha o build se 0055 ou o módulo do ledger faltarem.

## Success Criteria

- **SC-001**: O teste efêmero passa: 55 arquivos, segunda execução com 0 aplicadas, upgrade 0055, checksum divergente com exit 1.
- **SC-002**: `checkReference` não devolve `apto` nos casos de indisponibilidade, corpo inválido ou versão ausente.

## Fora deste incremento

Forti live, CML live, RouterOS, Proxmox, produção, leitura de segredo, banco Compose persistente, T1407, reseed RO, SoD e janela live.
