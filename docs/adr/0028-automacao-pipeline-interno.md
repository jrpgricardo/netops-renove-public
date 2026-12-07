# ADR-0028 — Pipeline de automação governada como módulo interno

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-06
**Data de proposta**: 2026-09-06 · **Data de aprovação**: 2026-09-06
**Escopo**: Incremento 5 / Corte A
**Origem**: spec `0042-automacao-governada-corte-a`; Constitution Princípio V (Humano no Circuito)

---

## Contexto

O Incremento 5 / Corte A precisa de um pipeline de governança de automação que:
1. Receba intenção em linguagem natural e produza plano estruturado.
2. Detecte conflitos com o estado atual do inventário.
3. Exija aprovação de perfil diferente do solicitante.
4. Registre tudo em trilha imutável fail-closed.
5. **NÃO execute nenhuma ação em equipamento** (Corte A).

Duas abordagens foram consideradas:

**Opção A — Módulo interno** (`lib/automacao/` dentro da aplicação web):
- Pipeline como código TypeScript invocado pelas rotas de API.
- LLM mock (ADR-0024) chamado internamente.
- Sem dependência de engine externa.

**Opção B — Microserviço de automação separado**:
- Serviço Python dedicado, separado do worker atual.
- Comunicação via fila ou gRPC.
- Dependência adicional de infraestrutura.

---

## Decisão

Adotar **Opção A — Módulo interno** para o Corte A.

---

## Decisões PM aprovadas (D-5-01 a D-5-07)

Todas aprovadas pelo PM Ricardo em 2026-09-06. Não há questão pendente.

### D-5-01 — Papéis que podem propor plano

**Decisão**: `engenheiro`, `gestor` e `admin_plataforma` (nomes RBAC NetOps 1A.1).
Papéis `analista_noc` e `leitor` não têm permissão `automation.plan.create`.

**Impacto**: guardas RBAC em `lib/automacao/` e matriz de permissão completa sem `?`.

### D-5-02 — Papéis que podem aprovar plano

**Decisão**: apenas `gestor` ou `admin_plataforma`. Solicitante MUST ≠ aprovador — regra absoluta
sem exceção de papel, ambiente ou configuração.

**Impacto**: permissão `automation.plan.approve` restrita; constraint `ck_auto_aprovacao` no banco.

### D-5-03 — TTL de expiração

**Decisão**: 48 horas a partir da transição para `aguardando_aprovacao`. A coluna `expires_at` é
definida nesse momento como `now() + INTERVAL '48 hours'`; NULL enquanto o plano está em `rascunho`
ou `requer_revisao`. A expiração é um evento auditado (`automation.plan.expired`).

**Impacto**: job de expiração em W3; `expires_at` no modelo de dados.

### D-5-04 — Autoaprovação

**Decisão**: negada em todos os ambientes, incluindo `dev` e `sandbox`. Não existe bypass. Tentativa
de auto-aprovação resulta em `403 auto_aprovacao_negada` com evento de segurança auditado
independentemente do resultado da operação.

**Impacto**: guarda de aplicação + constraint de banco `ck_auto_aprovacao`; sem flag de bypass por
ambiente.

### D-5-05 — Formato do preview

**Decisão**: preview retorna diff em **linguagem operacional** — pseudocomandos humanizados ou
descrição de mudança de política em linguagem natural. Proibido exibir configuração bruta de
equipamento, valor de credencial, senha, token ou certificado em qualquer campo da resposta.

**Impacto**: contrato `PlanPreview.diff_lines` com `description` em linguagem operacional;
varredura automática em testes.

### D-5-06 — Comportamento ao detectar conflito

**Decisão**:
- **Conflito impeditivo** (`severity = error`): bloqueia a transição para `aguardando_aprovacao`;
  plano vai para `requer_revisao` com `has_blocking_conflicts = true`. A aprovação via
  `POST /planos/:id/aprovar` devolve `409 conflito_imperativo_pendente`. O solicitante deve criar
  um novo plano após resolver o conflito (regenerar = novo `id`, D-5-07).
- **Conflito de alerta** (`severity = warning`): registrado, mas não bloqueia automaticamente.
  O solicitante deve confirmar ciência explicitamente via `POST /planos/:id/confirmar_ciencia`
  antes de submeter para aprovação.

**Impacto**: máquina de estados estendida com rota `confirmar_ciencia`; coluna
`has_blocking_conflicts` no modelo de dados; testes de cobertura dos dois cenários.

### D-5-07 — Imutabilidade do plano gerado

**Decisão**: `plan_structured` é gravado na **criação** do plano, na mesma transação da auditoria
(`automation.plan.created`), e **nunca sobrescrito**. Regenerar o plano equivale a criar um novo
registro via `POST /api/automacao/planos` (novo `id`); o plano original permanece inalterado no
histórico de auditoria. Não há `plan_structured_v2` nem versionamento interno.

**Impacto**: trigger ou constraint de banco rejeita `UPDATE` de `plan_structured`; `SR-087`
na spec; nota clara no modelo de dados e quickstart.

---

## Regras do módulo interno (Opção A aprovada)

1. Pipeline de 7 estágios (intenção → contexto → impacto → conflitos → plano → preview →
   aprovação/auditoria) implementado em `lib/automacao/` como módulo TypeScript puro, sem engine
   externa.
2. LLM mock (ADR-0024) mantido; nenhuma tool-use livre delegada ao modelo.
3. Worker Python (`apps/worker/`) **sem alteração**: sem driver PostgreSQL, sem token OpenBao,
   sem acesso a tabelas de planos (ADR-0010 preservado).
4. Aprovação via API web (não via worker), com auditoria fail-closed na mesma transação.
5. `plan_structured` gravado na criação e imutável (D-5-07).
6. Piso de cobertura 90% em `lib/automacao` e `lib/planos`, declarado em `vitest.config.ts`
   (CLAUDE.md §Pisos).

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — Módulo interno (**escolhida**) | Sem nova infraestrutura; deploy simples; fronteira worker preservada | Pipeline cresce junto com aplicação web |
| B — Microserviço | Isolamento de runtime; escalabilidade independente | Complexidade adicional; fora do escopo MVP; fila/gRPC = nova dependência |

---

## Consequências

- Fronteira do worker preservada: ADR-0010 não é afetado.
- Novas tabelas `automation_plan` e `automation_plan_conflict` com RLS (par org+ambiente).
- Coluna `has_blocking_conflicts` em `automation_plan` para eficiência na guarda de aprovação.
- Extensão de `audit_log.action_type` (migration `0035`).
- `lib/automacao/` torna-se módulo com piso de cobertura 90%.
- Migração para microserviço (Opção B) permanece possível em incremento futuro sem quebra de
  contrato de API.
- Nenhuma execução em equipamento neste corte ou em incrementos futuros sem ADR separado.

---

## Rastreabilidade

- Spec `0042-automacao-governada-corte-a/spec.md` (v1.0)
- Plan `0042-automacao-governada-corte-a/plan.md` (v1.0)
- Matriz `0042-automacao-governada-corte-a/contracts/permission-matrix.md` (v1.0)
- Contrato `0042-automacao-governada-corte-a/contracts/api-automacao-governada-v1.yaml` (v1.0)
- ADR-0010 (worker isolado — fronteira preservada)
- ADR-0024 (gateway LLM desacoplado)
- ADR-0026 (envelope auditoria copiloto)
- Constitution Princípio V (Humano no Circuito)
- Constitution Princípio III (Auditoria Imutável)
- PRD §5, §8.4, §9

---

## Emenda (2026-09-18) — lab RouterOS (0045 / SC-134)

Planos com **`sod_policy = lab_rbac`** (**ADR-0039** opção C) permitem `approved_by = created_by`
e execute pelo mesmo ator se o RBAC tiver as permissões. Planos **`strict`** e demais fluxos
Corte A mantêm D-5-02 / D-5-04. `sod_policy` é imutável e só o servidor define na criação.
Implementação = wave T1266+ (não nesta emenda documental).
