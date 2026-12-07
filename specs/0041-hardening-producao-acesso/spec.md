# Feature Specification: Hardening de Produção e Experiência de Acesso (Incremento 4.1)

**Feature Branch**: `feature/inc41-hardening-producao-acesso`

**Created**: 2026-09-05

**Status**: Planejamento aprovado — decisões PM D1–D7 em 2026-09-05 · **Sem implementação neste marco de docs**

**Input**: Fechar B-004, B-017, B-019, B-005, P0 de login/sessão e lacunas de quickstart/bootstrap admin, sem LLM real, AWX, automação de rede ou mudanças em equipamentos.

## Dependência

| Incremento | Relação |
|---|---|
| 1A.1–1A.2 | Auth, sessão, escopo, health, RECOVERY, firewall edge |
| 1B–3A | Compose, papéis PG, allowlist host |
| 4 | Integrado em `main` (`v4-copiloto-consulta-diagnostico`); Mock LLM permanece até DPA |

**Pré-requisito**: `main` em `6cf11f3` ou posterior com Inc 4; VM Linux só quando W4–W6 forem **autorizados na execução**.

**Artefatos**: `plan.md`, `data-model.md`, `tasks.md`, `quickstart.md`, `contracts/`, `checklists/`, ADR-0027, adendo ADR-0018.

## Decisões PM (aprovadas 2026-09-05)

| ID | Tema | Decisão |
|---|---|---|
| **D1** | Destino pós-login | Navegador: **`303 See Other`** + `Location`. Cliente programático/API: **`204`** sem corpo. **Proibido** usar `204 + Location` como redirect de navegador. |
| **D2** | Zero pares org+ambiente | Sessão **válida** + estado explícito **sem escopo**; sem nomes, contagens ou existência de outras organizações. **Adendo FR-006 (1A.1)** aplicado 2026-09-06. |
| **D2b** | Ambientes no seletor | Apenas ambiente `status=ativo` (e org `ativa`); arquivados **não** aparecem (`0034_scopes_only_active_env.sql`). |
| **D3** | Pós-recreate PG (B-017) | Restaurar **dump validado** no volume novo. **Não** iniciar volume vazio em ambiente persistente. |
| **D4** | Drill B-004 | **Mensal**, clone **efêmero isolado** na VM Linux; evidência sanitizada assinada pelo **Operador de Plataforma**. |
| **D5** | ADR B-019 | **Adendo** à ADR-0018 (não ADR novo). |
| **D6** | Materialização | Artefatos em `specs/0041-hardening-producao-acesso/` + ADR-0027 **agora**. |
| **D7** | W5 / W6 | **Não** pré-autorizados; exigem confirmação explícita no momento da execução. |

**Regras adicionais aprovadas**

- **W5** só após **W4 aprovado no ciclo corrente**, backup **T0** validado e **retido**.
- **W6** **não** no mesmo dia civil que **W5**.
- Esta etapa de planejamento: **nenhuma** ação destrutiva, firewall, volume, banco, credencial ou VM.

## Visão

Instalação persistente e jornada de acesso alinhadas à constituição: bootstrap PostgreSQL sem superusuário de runtime legado, recuperação exercitada, INPUT coerente nas bridges edge e dados, login previsível e falhas de infra sem vazamento.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Drill periódico de restauração (B-004) (Priority: P1)

Como **Operador de Plataforma**, quero executar um drill mensal de restore de PostgreSQL e OpenBao em clone efêmero isolado e assinar evidência sanitizada, para que a promoção não dependa de backup nunca testado.

**Why this priority**: bloqueia B-017 e promoção.

**Independent Test**: script/checklist de drill passa em clone; RTO medido; evidência sem segredos; assinatura do Operador de Plataforma.

**Acceptance Scenarios**:

1. **Given** backup lógico PG + artefato de cofre conforme `RECOVERY.md`, **When** restore no clone efêmero, **Then** app sobe o suficiente para validar persistência e health.
2. **Given** drill concluído, **When** evidência é arquivada, **Then** contém data, duração, pass/fail, identificação do artefato (hash/caminho) e **não** contém valores de segredo.
3. **Given** falha no drill, **When** resultado é registrado, **Then** W5 permanece bloqueado até novo ciclo aprovado.

### User Story 2 — Migrar volume PG sem bootstrap SUPERUSER (B-017) (Priority: P1)

Como **Operador de Plataforma**, quero recriar o volume com `POSTGRES_USER=netops_boot`, restaurar dump validado e completar a 0018, para que `netops_owner` não seja SUPERUSER/BYPASSRLS em instalação persistente.

**Why this priority**: bloqueador de promoção (classificação 2026-08-30).

**Independent Test**: `pg_roles` mostra `netops_owner` sem `rolsuper`/`rolbypassrls`; app conecta como `netops_app`.

**Acceptance Scenarios**:

1. **Given** W4 aprovado no ciclo corrente e T0 retido, **When** PM confirma W5 explicitamente, **Then** recreate + restore dump + migrate executam conforme runbook.
2. **Given** volume novo, **When** migrações aplicam, **Then** 0018 completa sem erro de bootstrap.
3. **Given** restore falhou, **When** rollback, **Then** volume/artefato T0 é usado; T0 não é apagado.

### User Story 3 — INPUT em `netops-data0` (B-019) (Priority: P1)

Como responsável por segurança de host, quero INPUT espelhado em `-i netops-data0` com exceções só para PostgreSQL e OpenBao, para que a app não alcance SSH/outros serviços do host pela bridge de dados.

**Independent Test**: de `web`, destino host:22 via data0 negado; :5432 e :8200 ok; regressão edge/worker intacta.

**Acceptance Scenarios**:

1. **Given** confirmação explícita W6 em dia **distinto** de W5, **When** regras aplicam, **Then** casos de isolamento passam.
2. **Given** regras aplicadas, **When** app sobe, **Then** PG e OpenBao continuam alcançáveis.

### User Story 4 — Destino após login (B-005) (Priority: P1)

Como **operador**, quero ser levado ao destino correto após login no navegador (1 / N / 0 pares), sem vazamento entre organizações.

**Independent Test**: E2E três caminhos; API recebe 204; navegador recebe 303+Location.

**Acceptance Scenarios**:

1. **Given** exatamente um par ativo, **When** login no navegador, **Then** `303` para o destino desse escopo.
2. **Given** mais de um par, **When** login no navegador, **Then** `303` para o seletor de escopo.
3. **Given** zero pares, **When** login com credenciais válidas, **Then** sessão válida + `303` para estado sem escopo; UI não revela outras orgs.
4. **Given** cliente API programático, **When** login ok, **Then** `204` sem corpo (cookie de sessão); **sem** depender de `Location`.

### User Story 5 — Falhas de infra sanitizadas (P0) (Priority: P1)

Como **operador**, quero que falhas de infraestrutura em `POST /api/auth/login` e `GET /api/session/scope` devolvam `erro_interno` estruturado, nunca detalhe de driver/stack.

**Acceptance Scenarios**:

1. **Given** pool/DB indisponível, **When** login ou GET scope, **Then** corpo com `error: erro_interno` (ou equivalente contratual) e status 500 coerente; sem SQL/mensagem de driver.
2. **Given** mesma falha, **When** comparar com PUT scope, **Then** padrão alinhado.

### User Story 6 — Quickstart e bootstrap admin (Priority: P2)

Como **instalador**, quero quickstart com `GET /api/health` e fluxo de bootstrap do primeiro administrador documentado.

**Acceptance Scenarios**:

1. **Given** quickstart do 4.1, **When** seguir health, **Then** usa `/api/health` (não `/api/healthz` da web).
2. **Given** instalação nova, **When** seguir bootstrap, **Then** aponta `provision_demo_org` / provisionador admin sem expor segredos.

## Requirements *(mandatory)*

### Functional

- **FR-070**: Documentar e executar procedimento de backup/restore PG + cofre alinhados a `RECOVERY.md`, em clone efêmero isolado (D4).
- **FR-071**: Registrar evidência de drill: data, operador (Operador de Plataforma), duração, pass/fail, referência do artefato; sanitizada.
- **FR-072**: Runbook B-017: pré-checagens → T0 → confirmação → recreate `netops_boot` → restore dump (D3) → migrate → assert `pg_roles` (execução W5 fora deste marco W1–W4).
- **FR-073**: Política host: INPUT em `netops-data0` espelhando edge + exceções PG:5432 / OpenBao:8200 (adendo ADR-0018; execução W6 fora deste marco).
- **FR-074**: Pós-login: D1 + três destinos B-005; contrato atualizado junto do código.
- **FR-075**: Login e GET scope: exceções de infra → `erro_interno` sanitizado.
- **FR-076**: Quickstart: health `GET /api/health` e bootstrap admin corretos.
- **FR-077**: W5 bloqueado sem W4 do ciclo corrente + T0 retido; W6 em dia civil distinto de W5; ambos com confirmação explícita (D7).

### Security

- **SR-070**: Evidência de drill sem valores de cofre/senha.
- **SR-071**: B-017 só após B-004 aprovado no ciclo corrente.
- **SR-072**: Estado sem escopo não revela outras organizações (D2).
- **SR-073**: Mensagem ao cliente de falha de infra não diferencia causa interna (DB vs cofre etc.).
- **SR-074**: Regras data0 não abrem SSH/outros serviços do host à app.
- **SR-075**: Detecção navegador vs API para D1 não usa `204+Location` como redirect de browser.
- **SR-010**: Revisado (D2): credencial inválida permanece indistinguível; usuário válido com zero pares → sessão + sem escopo (não 401 de credencial).

### Success criteria

- **SC-070**: Drill B-004 mensal com RTO documentado e evidência assinada.
- **SC-071**: Pós-W5: `netops_owner` sem super/bypass; serviços nos papéis corretos (W5).
- **SC-072**: Pós-W6: SSH via data0 negado; PG/OpenBao ok (W6).
- **SC-073**: E2E B-005 1/N/0 + API 204; anti-leak no caso 0.
- **SC-074**: Falha de infra P0 → `erro_interno`, sem 500 cru.
- **SC-075**: Quickstart sem caminho morto `healthz` na web.

## Fora de escopo

- Provedor LLM real / DPA; Automação Governada / AWX; escrita em equipamento.
- Pré-autorização de W5/W6 neste documento.
- `docker system prune`, `compose down -v` sem confirmação nomeada na execução.
- Volume vazio como estratégia de migração persistente (D3).

## Rastreabilidade backlog

| Item | Pacote |
|---|---|
| B-004 | W4 |
| B-017 | W5 |
| B-019 | W6 |
| B-005 | W3 |
| P0 login/sessão | W2 |
| Quickstart / bootstrap | W1 |
