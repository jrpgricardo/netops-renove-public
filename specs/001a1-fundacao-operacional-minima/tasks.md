# Tasks: Fundação Operacional Mínima (1A.1)

**Input**: Design documents from `/specs/001a1-fundacao-operacional-minima/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Revisão 4**: 2026-08-26 — regenerado após a divisão do 1A em 1A.1 e 1A.2 (ADR-0005 rev.4). Saíram as
tarefas de worker, PKI, ingestão, preflight, sondagem, alertas, métricas e retenção por tipo. Entrou a
transação compartilhada (FR-047). **Não há tarefas de 1A.2 nem de 1B aqui.**

**Tests**: incluídos. Tenancy, RBAC, auditoria e segredos são risco crítico pela Constitution, e
exigem unidade, integração e **caso negativo**. O piso de cobertura está em `plan.md`.

**Rastreabilidade**: cada tarefa cita os requisitos que atende; a tabela **Cobertura de Requisitos** faz
o caminho inverso. As duas direções são verificadas no CI (T062).

## Format: `[ID] [P?] [Story] Descrição — (requisitos)`

`[P]` = paralelizável: arquivo diferente e **sem dependência de tarefa incompleta**.

---

## Phase 1: Setup

- [X] T001 Criar a estrutura do monorepo conforme a árvore de `plan.md` — (FR-001)
- [X] T002 [P] Inicializar `apps/web` com Next.js 15, TypeScript, Tailwind e shadcn/ui em `apps/web/package.json` — (FR-001)
- [X] T003 [P] Configurar TypeScript estrito, lint, Vitest e o **piso de cobertura** de `plan.md` em `apps/web/{tsconfig.json,eslint.config.js,vitest.config.ts,.prettierrc}` — (SC-010)
- [X] T004 Escrever `deploy/compose/docker-compose.yml` com **três** serviços: web, postgres e openbao — (FR-023)
- [X] T005 [P] Configurar Drizzle e o runner de migrações em `db/migrations/` e `apps/web/drizzle.config.ts` — (FR-002)
- [X] T006 [P] Configurar Testcontainers para PostgreSQL em `apps/web/tests/support/containers.ts`, com utilitário de injeção de falha na escrita da trilha — (SC-003, SC-005, SC-019)
- [X] T007 Publicar os contratos em `packages/contracts/` e gerar tipos — (FR-010, FR-040)
- [X] T008 [P] Configurar o CI em `.github/workflows/ci.yml`: testes, contratos, varredura de segredos e **piso de cobertura** de `plan.md` — (SC-004, SC-010)

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ Nenhuma jornada começa antes desta fase.**

- [X] T009 Migração do schema base em `db/migrations/0001_base.sql`: `organization`, `environment`, `operational_unit`, `user`, `user_membership`, `session` — (FR-001, FR-002, FR-003)
- [X] T010 Migração de RLS em `db/migrations/0002_rls.sql`: políticas exigindo `app.current_org` **e** `app.current_env`, sobre papel sem `BYPASSRLS` — **depende de T009** — (FR-004, SR-001)
- [X] T011 Migração da trilha em `db/migrations/0003_audit.sql`: `audit_log` com `retention_until`, `REVOKE UPDATE, DELETE` e trigger de bloqueio — **depende de T009** — (FR-013, FR-014, FR-016, SR-004)
- [X] T012 Migração de `retention_policy` com o prazo padrão da organização em `db/migrations/0004_retention.sql` — **depende de T009** — (FR-016)
- [X] T013 Implementar o contexto de escopo em `apps/web/lib/scope/context.ts`: fixa organização e ambiente por transação e falha quando qualquer um faltar — **depende de T010** — (FR-004, SR-001)
- [X] T014 Implementar o motor de RBAC em `apps/web/lib/rbac/engine.ts`, derivado de `contracts/rbac-matrix.md`, negando por padrão — (FR-009, FR-010, SR-003)
- [X] T015 Implementar a escrita transacional de auditoria em `apps/web/lib/audit/writer.ts`: o registro é gravado **na mesma transação** da operação, e a falha reverte tudo — **depende de T011, T013** — (FR-012, FR-013, FR-047)
- [X] T016 Implementar a redação centralizada em `apps/web/lib/audit/redact.ts`, aplicada antes de log, resposta e persistência — (SR-002)
- [X] T017 Implementar a propagação de correlação em `apps/web/lib/observability/correlation.ts`: gera quando ausente e registra o fato — (FR-037)
- [X] T018 Implementar o log estruturado sem segredos em `apps/web/lib/observability/logger.ts` — **depende de T016, T017** — (FR-036, SR-002)
- [X] T019 [P] Teste de integração de RLS em `apps/web/tests/integration/rls.spec.ts`: consulta sem escopo fixado retorna vazio — (FR-004, SR-001, SC-005)
- [X] T020 [P] Teste de imutabilidade em `apps/web/tests/integration/audit-immutable.spec.ts`: `UPDATE` e `DELETE` falham por privilégio — (FR-014, SR-004, SC-003)
- [X] T021 [P] **Teste da transação compartilhada** em `apps/web/tests/integration/audit-atomicity.spec.ts`: injetar falha na inserção da trilha e exigir que a operação seja revertida — **depende de T006, T015** — (FR-047, SC-019)
- [X] T022 [P] Teste unitário do motor de RBAC em `apps/web/tests/unit/rbac.spec.ts`: percorre a matriz exigindo negativa em cada célula negada — (FR-010, SR-003)

**Checkpoint**: fundação pronta.

---

## Phase 3: User Story 1 — Escopo, identidade e perfis (P1) 🎯 MVP

**Independent Test**: duas organizações com dois ambientes cada; nenhum usuário enxerga dado de outra
organização nem de outro ambiente, por nenhum caminho.

### Tests

- [X] T023 [P] [US1] Isolamento entre organizações e ambientes em `apps/web/tests/integration/tenant-isolation.spec.ts`, cobrindo identificador direto, busca, filtro, contagem e exportação — (SR-001, SC-005)
- [X] T024 [P] [US1] Caso negativo de autorização em `apps/web/tests/integration/rbac-denial.spec.ts`, exigindo registro que não revela o recurso — (FR-009, SR-014)
- [X] T025 [P] [US1] Revogação imediata de sessão em `apps/web/tests/integration/session-revoke.spec.ts` — (FR-007)
- [X] T026 [P] [US1] Recusa de remoção **e de rebaixamento** do último administrador em `apps/web/tests/integration/users-admin.spec.ts` e `admin-routes.spec.ts` — (FR-011)
- [X] T027 [P] [US1] **Caso negativo de SR-012** em `apps/web/tests/integration/secret-not-recoverable.spec.ts`: nenhum caminho devolve o segredo do usuário; só existe redefinição — (SR-012)
- [X] T028 [P] [US1] Origem confiável atrás de proxy em `apps/web/tests/unit/trusted-proxy.spec.ts`: cabeçalho de origem não declarada é ignorado — (SR-011)

### Implementação

- [X] T029 [P] [US1] Modelos de organização, ambiente e unidade operacional em `apps/web/lib/scope/models.ts` — (FR-001, FR-002, FR-003)
- [X] T030 [P] [US1] Autenticação em `apps/web/lib/auth/authenticate.ts` com os defaults de FR-005: 12 caracteres, bloqueio após 5 tentativas com espera 1/2/4/8 min e teto 15 min, mensagem idêntica — (FR-005, SR-010)
- [X] T031 [US1] Sessão do lado do servidor em `apps/web/lib/auth/session.ts`: par organização e ambiente, inatividade de 30 min, máximo absoluto de 12 h, revogação imediata — **depende de T013** — (FR-006, FR-007, SR-013)
- [X] T032 [US1] Resolução de origem confiável em `apps/web/lib/auth/origin.ts` e limites de requisição — (SR-010, SR-011)
- [X] T033 [US1] Troca de escopo ativo em `apps/web/app/api/session/scope/route.ts`, emitindo nova sessão e revogando a anterior — **depende de T031** — (FR-006)
- [X] T034 [P] [US1] Rotas de ambiente em `apps/web/app/api/environments/route.ts`, exigindo ao menos um por organização — (FR-002, FR-011)
- [X] T035 [P] [US1] Rotas de unidade operacional em `apps/web/app/api/operational-units/route.ts`, com arquivamento que preserva os ativos — (FR-003)
- [X] T036 [US1] Usuários em `apps/web/app/api/users/route.ts` e atribuição de perfil por ambiente em `apps/web/app/api/users/[id]/membership/route.ts`, recusando remoção e rebaixamento do último administrador — **depende de T014** · **divergência**: a atribuição foi entregue em `PUT /api/users` com o usuário no corpo e movida para o endereço canônico que o contrato publica na reconciliação do 1A.1 (B-009) — (FR-008, FR-011)
- [X] T037 [US1] Restrição opcional por unidade operacional no motor de RBAC em `apps/web/lib/rbac/engine.ts` — **depende de T014** — (FR-004)
- [X] T038 [US1] Resolução de perfil efetivo por requisição em `apps/web/lib/rbac/principal.ts`: perfil, estado da organização e restrição por unidade lidos do banco a cada chamada, nunca copiados para a sessão — **depende de T031** — (FR-049)
- [X] T039 [US1] Recusa de arquivamento com dependente em `apps/web/lib/scope/archive-guard.ts`: ambiente com credencial ativa e usuário responsável por credencial são bloqueados, com a lista do que impede — (FR-050, SC-021)
- [X] T040 [P] [US1] Telas de login e redefinição em `apps/web/app/(auth)/` — (FR-005, SR-012)
- [X] T041 [P] [US1] Tela administrativa de ambientes e unidades em `apps/web/app/(org)/ambientes/page.tsx` — (FR-002, FR-003)
- [X] T042 [P] [US1] Tela administrativa de usuários, perfis e seletor de escopo em `apps/web/app/(org)/usuarios/page.tsx` — (FR-006, FR-008)

**Checkpoint**: a plataforma opera múltiplos clientes e ambientes com acesso controlado.

---

## Phase 4: User Story 2 — Auditoria append-only mínima (P2)

**Independent Test**: nenhuma operação altera registro; a falha de gravação reverte a operação; o
descarte gera evento não descartável.

### Tests

- [X] T043 [P] [US2] Cobertura de eventos em `apps/web/tests/integration/audit-coverage.spec.ts`: percorre a lista de FR-012 exigindo registro — (FR-012, SC-002)
- [X] T044 [P] [US2] Descarte em `apps/web/tests/integration/audit-discard.spec.ts`: gera evento completo, e o evento não é descartável — (FR-016, SC-003)
- [X] T045 [P] [US2] Escopo da exportação em `apps/web/tests/integration/audit-export.spec.ts`: só ambientes acessíveis, mascarada e ela própria registrada — (FR-015, SR-002)

### Implementação

- [X] T046 [P] [US2] Consulta da trilha em `apps/web/app/api/audit/route.ts`, apenas leitura — (FR-014, FR-015)
- [X] T047 [US2] Exportação em `apps/web/app/api/audit/export/route.ts`, mascarada e registrada — **depende de T016** — (FR-015, SR-002)
- [X] T048 [P] [US2] Consulta do prazo padrão em `apps/web/app/api/retention-policies/route.ts` — (FR-016)
- [X] T049 [US2] Processo administrativo de descarte em `db/maintenance/discard_expired.sql`, sob papel separado do da aplicação — **depende de T011** — (FR-016)
- [X] T050 [P] [US2] Tela administrativa de auditoria em `apps/web/app/(org)/auditoria/page.tsx`, com filtros persistentes — (FR-015)

**Checkpoint**: nenhuma operação registrável sobrevive sem registro, e nenhum registro pode ser apagado.

---

## Phase 5: User Story 3 — Cofre e ciclo de vida de credenciais (P3)

**Independent Test**: o segredo não é recuperável por nenhuma superfície; o cofre nega caminho de outro
ambiente; a trilha do cofre não registra leitura de valor alguma.

### Tests

- [X] T051 [P] [US3] **Caso negativo de FR-024** em `apps/web/tests/integration/credential-metadata-only.spec.ts`: consulta, lista, edição e exportação devolvem apenas metadados — (FR-024, SR-002, SC-004)
- [X] T052 [P] [US3] **Ausência de leitura** em `apps/web/tests/integration/vault-no-read.spec.ts`: zero leituras de valor na trilha do cofre em toda a suíte — (SR-008, SC-009)
- [X] T053 [P] [US3] Caso negativo de perfil em `apps/web/tests/integration/credential-rbac.spec.ts`: Analista não cria, não rotaciona, não revoga — (FR-022, SR-003)

### Implementação

- [X] T054 [P] [US3] Cliente do cofre em `apps/web/lib/vault/client.ts`, com escrita e referência e **sem caminho de leitura de valor** — (FR-023, SR-007, SR-008)
- [X] T055 [US3] Criação em escrita única em `apps/web/app/api/credentials/route.ts`, sem ecoar o segredo — **depende de T054** — (FR-022, FR-024, SR-007)
- [X] T056 [P] [US3] Rotação e revogação em `apps/web/app/api/credentials/[id]/rotate/route.ts` e `.../revoke/route.ts`, auditadas sem conter segredo — (FR-025)
- [X] T057 [US3] Revogação irreversível em `apps/web/lib/vault/revoke.ts`: destrói todas as versões do segredo no cofre, sem caminho de reativação, com confirmação explícita advertindo que não há desfazer — **depende de T054** — (FR-051, SC-021)
- [X] T058 [US3] Política do OpenBao por prefixo de organização e ambiente em `deploy/compose/openbao/policies/` — (SR-001, SR-008)
- [X] T059 [P] [US3] Catálogo de tipos de autenticação em `apps/web/lib/vault/methods.ts` — (FR-026)
- [X] T060 [P] [US3] Tela administrativa de credenciais em `apps/web/app/(org)/credenciais/page.tsx`, exibindo apelido, tipo, responsável, versão e estado — (FR-024)

**Checkpoint**: segredos saem de planilha e passam a ter custódia, versão e responsável.

---

## Phase 6: Polish & Cross-Cutting

> **T061 e T062 foram antecipadas para a Fase 2** por decisão de 2026-08-26: o
> CI já as invocava, e um CI que chama gate inexistente é CI quebrado. As duas
> pegaram defeitos reais assim que rodaram — quatro requisitos sem tarefa e três
> ações com efeito sem declaração de auditoria.

- [X] T061 Testes de contrato em `apps/web/tests/contract/`, confirmando também as **ausências**: nenhuma rota revela credencial, altera auditoria, faz preflight, ingere evento ou registra destino — (FR-014, FR-024, FR-040, SR-007)
- [X] T062 Verificador de rastreabilidade em `apps/web/tests/contract/traceability.spec.ts`: falha quando um requisito não tem tarefa, **ou** quando uma tarefa não cita requisito — (SC-010)
- [X] T063 [P] Jornada ponta a ponta do vertical slice em `apps/web/tests/e2e/slice.spec.ts`: login, criar organização e ambiente, atribuir perfil, provisionar credencial e ver os eventos na trilha — (SC-001, SC-002, SC-005)
- [X] T064 [P] Rota de saúde de banco e cofre em `apps/web/app/api/health/components/route.ts` e tela em `apps/web/app/(org)/saude/page.tsx` — (FR-036)
- [X] T065 [P] Auditoria de acessibilidade nas telas administrativas: teclado, contraste e rótulo textual além da cor — (FR-036)
- [X] T066 [P] Procedimento de recuperação em `deploy/compose/maintenance/RECOVERY.md`, cobrindo banco e cofre separadamente e declarando o irrecuperável em cada perda — (FR-016, FR-023)
- [X] T067 Linha de base de desempenho em `apps/web/tests/integration/audit-latency.spec.ts`: mede o p95 das operações administrativas com a escrita transacional no caminho, sob a carga do piloto, e falha acima de 500 ms — (FR-048, SC-020)

---

## Cobertura de Requisitos (requisito → tarefas)

| Requisito | Tarefas |
|---|---|
| FR-001 a FR-004 | T001, T009, T010, T013, T019, T029, T034, T035, T037 |
| FR-005 a FR-007 | T025, T030, T031, T033, T040 |
| FR-008 a FR-011 | T014, T022, T024, T026, T034, T036 |
| FR-012 a FR-016 | T011, T012, T015, T020, T043, T044, T045, T046, T047, T048, T049, T050, T061, T066 |
| FR-022 a FR-026 | T051, T053, T054, T055, T056, T059, T060, T061 |
| FR-036, FR-037 | T017, T018, T064, T065 |
| FR-040 | contrato apenas — `contracts/allowlist-extension.md`; T061 confirma a ausência de rota |
| FR-047 | T006, T015, T021 |
| SR-001 a SR-004 | T010, T013, T014, T019, T020, T022, T023, T058 |
| SR-007, SR-008 | T052, T054, T055, T058, T061 |
| SR-010 a SR-014 | T024, T027, T028, T030, T031, T032, T040 |
| SC-001 a SC-005 | T006, T019, T020, T023, T043, T044, T051, T063 |
| SC-009, SC-010, SC-019 | T003, T008, T021, T052, T062 |
| FR-048, SC-020 | T067 |

**FR-040 é a única entrada sem tarefa de implementação**, por decisão explícita: o ponto de extensão é
um contrato, não código.

---

## Dependencies

```
Setup (T001-T008)
   ↓
Foundational (T009-T022)   ← BLOQUEIA todas as jornadas
   ↓
US1 (T023-T042) ← MVP
   ↓
US2 (T043-T050)
   ↓
US3 (T051-T060)
   ↓
Polish (T061-T067)
```

Não há dependências entre processos: o incremento tem um runtime só.

## Parallel Execution Examples

- **Setup**: T002, T003 juntas; depois T005, T006, T008.
- **Foundational**: T019, T020, T022 juntas depois de T009 a T018. T021 depende de T006 e T015;
  T015 de T011 e T013; T018 de T016 e T017.
- **US1**: T023 a T028 juntas; depois T029, T030 juntas e T040 a T042 juntas.
- **US3**: T051 a T053 juntas; depois T054, T056, T059, T060.
- **Polish**: T063 a T066 juntas.

## Implementation Strategy

**MVP = Setup + Foundational + US1** (40 tarefas). Ao final, a plataforma opera duas organizações com
ambientes separados e acesso controlado, com toda ação auditada e revertida se o registro falhar.

**O vertical slice completo são as 64 tarefas**: login, escopo, permissão, referência de segredo e
evento de auditoria, demonstráveis de ponta a ponta com três serviços.

**Não gere tarefas do 1A.2, do 1B nem do Incremento 2 antes da convergência deste.**

---

## Phase 7: Convergence

> Anexada por `/speckit-converge` em 2026-08-27, após as 67 tarefas originais convergirem nos oito
> gates. As lacunas abaixo são de CÓDIGO, não de planejamento: o gate de rastreabilidade confere que
> todo requisito tem tarefa e toda tarefa cita requisito — e passava. O que faltava era a
> implementação de partes que as tarefas descreviam de forma ampla demais para revelar a ausência.

- [X] T068 **CRITICAL** [US1] Desativação de usuário em `apps/web/app/api/users/[id]/deactivate/route.ts`: revoga imediatamente todas as sessões ativas (`revokeAllForUser`), recusa quando o usuário é responsável por credencial ativa listando o que impede (`guardUserDeactivate`), e recusa quando deixaria a organização sem administrador (`assertNotLastAdmin`) — auditada na mesma transação — (FR-007, SC-021) · lacuna: missing
- [X] T069 [US1] Administração de organização em `db/maintenance/administer_organization.sql`: criação e alteração de nome e das políticas de retenção e frescor, sob o papel `netops_owner`, com `slug` imutável após a criação. **Divergência em relação ao planejado**: não existe rota HTTP. `organization` está sob RLS por `id = current_org()` e a criação da primeira organização antecede qualquer sessão, então a inserção pela aplicação seria recusada pelo `WITH CHECK`; provisionar tenant ficou como ato administrativo fora do caminho da aplicação (FR-001 e SC-001 foram atualizados em 2026-08-27 por decisão do responsável pelo produto). A célula `org.update` permanece na matriz sem rota que a exerça por inteiro — assimetria aceita e registrada em `docs/backlog.md` (B-006) — (FR-001, SC-001) · lacuna: fechada por script administrativo
- [X] T070 [US2] Escrita da política de retenção em `apps/web/app/api/retention-policies/route.ts`: hoje só existe leitura, e FR-016 trata o prazo como algo que a organização define. Sob `org.update`, auditada, sem permitir prazo não positivo — (FR-016) · lacuna: partial
- [X] T071 [P] Registrar o fato de a correlação ter sido gerada pela plataforma: `resolveCorrelation` já devolve `generated`, mas nenhum caminho o consome — FR-037 exige que a ausência de identificador na requisição seja registrada — (FR-037) · lacuna: partial
