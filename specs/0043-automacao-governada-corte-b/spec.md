# Feature Specification: Automação Governada por IA — Corte B (Incremento 5)

**Status**: Aprovado pelo PM · **Data**: 2026-09-11 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-11 — decisões D-5-B-01 a D-5-B-10 e ADRs 0029–0032.
**Dependência**: Corte A (`specs/0042-automacao-governada-corte-a/`) **implementado** — pipeline de governança até `aprovado`, sem execução.
**Artefatos deste marco**: `spec.md`, `plan.md`, `data-model.md`, `quickstart.md`, `tasks.md`,
`contracts/api-automacao-governada-v2.yaml`, `contracts/permission-matrix.md` (**sem células `?`**),
`checklists/requirements.md`, `checklists/quality.md`, ADRs 0029–0032 (**Aprovados**).

> **Implementação de código / AWX / Compose**: bloqueada até autorização explícita do PM
> (plano W5–W8-CorteB). Este documento fecha o planejamento.

---

## Visão

O Corte B entrega a **execução governada** de planos já aprovados no Corte A: catálogo de playbooks
tipados, motor AWX, aprovação real com segregação de funções, janelas de mudança, pré/pós-validação,
rollback declarado, auditoria fail-closed e limites de escrita por fornecedor.

O Corte A permanece a fonte de verdade do plano. O Corte B **não regenera** `plan_structured` e **não**
dispensa aprovação humana. IA e automação MUST NOT disparar escrita autonomamente (Constitution V).

Estágios 8+ (pós-`aprovado`):

1. Vincular plano aprovado a playbook tipado do catálogo.
2. Verificar janela de mudança e segregação (**executor ≠ solicitante** do plano; aprovador
   pode executar — D-5-B-01/02).
3. Pré-validar alvo, allowlist, backup recente e limites por fornecedor.
4. Disparar job AWX (única via de escrita em equipamento neste corte).
5. Acompanhar status, cancelar quando seguro, registrar evidências.
6. Pós-validar e, se o playbook declarar, oferecer ou executar rollback (D-5-B-04).
7. Persistir trilha fail-closed na mesma transação de cada transição crítica.

---

## Dependências

| Dependência | Estado exigido |
|-------------|----------------|
| Incremento 5 / Corte A (0042) | Implementado: planos, preview, aprovação, RLS, auditoria |
| ADR-0028 | Aprovado — pipeline interno até `aprovado` |
| ADR-0010 | Worker sem PostgreSQL e sem OpenBao |
| ADR-0020 | Allowlist de dispositivos em três camadas |
| ADR-0008 / Constitution III | Trilha fail-closed; disponibilidade da trilha é teto |
| ADR-0016 | Secret-bridge nomeado; worker não acessa cofre |
| Incremento 2 (dispositivos) | Cadastro, validação e allowlist operacionais |
| ADRs 0029–0032 | **Aprovados** — PM Ricardo, 2026-09-11 |

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Catálogo de playbooks tipados (Priority: P0)

Como **administrador da plataforma**, quero publicar playbooks AWX aprovados com tipo, finalidade,
plataformas, risco, parâmetros, pré/pós-checagens e declaração de rollback, para que ninguém execute
comando solto nem playbook fora do catálogo.

**Independent Test**: listar catálogo no par org+ambiente; playbook sem tipo ou sem declaração de
risco é recusado; execução de id inexistente no catálogo retorna `409 playbook_nao_catalogado`.

**Acceptance Scenarios**:

1. **Given** playbook com esquema de parâmetros válido, **When** publicado, **Then** fica visível só
   no par org+ambiente e exige `automation.catalog.publish`.
2. **Given** playbook de risco alto sem campo `rollback_declared`, **When** publicar, **Then** 422
   `rollback_nao_declarado`.
3. **Given** plano aprovado apontando playbook inativo, **When** executar, **Then** 409
   `playbook_inativo` e evento auditado.

### User Story 2 — Aprovação real e segregação de funções (Priority: P0)

Como **gestor**, quero que só plano `aprovado` no Corte A possa ser executado, e que o executor não
bypass a política de quatro olhos, para que escrita em equipamento nunca seja autoautorizada.

**Independent Test**: `POST .../executar` em plano `aguardando_aprovacao` → 409; autoexecução pelo
solicitante quando a política exigir segregação → 403 auditado (D-5-B-02).

**Acceptance Scenarios**:

1. **Given** plano `aprovado` por gestor distinto, **When** papel autorizado dispara execução,
   **Then** job AWX é criado e `automation.execution.started` é gravado na mesma transação.
2. **Given** o solicitante tenta executar quando D-5-B-02 exigir executor ≠ solicitante,
   **When** `POST .../executar`, **Then** 403 `segregacao_funcoes` + evento que sobrevive à recusa.
3. **Given** autoaprovação já negada no Corte A (D-5-04), **When** qualquer atalho de execução,
   **Then** recusa; não existe modo sandbox que execute sem aprovação.

### User Story 3 — Janela de mudança (Priority: P0)

Como **gestor**, quero informar período, justificativa e plano de rollback da janela, para que
escrita fora da janela seja **bloqueada** com `409 fora_da_janela` (D-5-B-03 **A**).

**Independent Test**: relógio controlado fora da janela → código `fora_da_janela`; dentro da janela
com plano aprovado → execução aceita. Rollback automático declarado após falha de pós-validação
de execução ativa MAY ocorrer fora da janela.

**Acceptance Scenarios**:

1. **Given** janela ativa cobrindo o par e o risco do playbook, **When** executar, **Then** segue.
2. **Given** agora fora da janela, **When** executar, **Then** 409 `fora_da_janela` + auditoria.
3. **Given** janela sem justificativa, **When** criar janela, **Then** 422.
4. **Given** execução ativa com pós-checagem falha e playbook com rollback automático declarado,
   **When** compensação dispara fora da janela, **Then** permitida (exceção D-5-B-03) e auditada.

### User Story 4 — Execução via AWX (Priority: P0)

Como **gestor** ou **admin_plataforma** (D-5-B-01 **A**), quero disparar o playbook catalogado
ligado ao plano aprovado e acompanhar o estado real do job, para que a plataforma não finja
sucesso nem esconda execução parcial. O solicitante do plano **não** dispara (D-5-B-02 **B**).

**Independent Test**: callback AWX autenticado atualiza estado; corpo sem claim interna válida é
recusado; execução parcial NÃO é resumida como sucesso (Constitution V).

**Acceptance Scenarios**:

1. **Given** pré-checagens ok, **When** executar, **Then** status `enfileirado` → `em_execucao`.
2. **Given** AWX indisponível, **When** executar, **Then** falha fechada (`erro_interno` ou
   `motor_indisponivel`), plano permanece `aprovado`, sem escrita.
3. **Given** job parcial, **When** consultar, **Then** alvos concluídos, falhos e não iniciados.

### User Story 5 — Pré e pós-validação (Priority: P0)

Como **engenheiro**, quero pré-checagens (acesso, alvo elegível, backup recente, allowlist, limites
do fornecedor, dados do playbook) e pós-checagens definidas pelo playbook, para não escrever às cegas.

**Independent Test**: backup ausente ou alvo fora da allowlist bloqueia disparo; pós-checagem falha
registra evidência e transita para `pos_checagem_falhou` (rollback conforme D-5-B-04).

**Acceptance Scenarios**:

1. **Given** dispositivo fora da allowlist (ADR-0020), **When** pré-validar, **Then** recusa
   `alvo_fora_da_faixa`.
2. **Given** classe de comando não permitida para o fornecedor, **When** pré-validar, **Then** 409
   `limite_fornecedor`.
3. **Given** pós-checagem falha, **When** callback, **Then** evidência persistida; não marca sucesso.

### User Story 6 — Rollback (Priority: P0)

Como **gestor**, quero que playbook de risco alto declare rollback, condições e aprovação adicional,
para reverter com o mesmo rigor da ida.

**Independent Test**: risco alto sem declaração → não publica; rollback é nova execução ligada à
original, nunca escrita ad hoc.

**Acceptance Scenarios**:

1. **Given** execução `pos_checagem_falhou` e playbook com rollback, **When** solicitar rollback,
   **Then** segue D-5-B-04 (automático vs humano vs declaração).
2. **Given** playbook sem rollback, **When** `POST .../rollback`, **Then** 409 `rollback_indisponivel`.
3. **Given** rollback, **When** concluir, **Then** trilha liga `execution_id` original e de compensação.

### User Story 7 — Auditoria fail-closed (Priority: P0)

Como **administrador**, quero que disparo, callback, cancelamento e rollback não persistam se a
trilha falhar, para não haver escrita sem rastro (ADR-0008, Constitution III).

**Independent Test**: injetar falha de `recordAudit` na transação de `executar` → operação revertida;
negativa de autorização gera evento que sobrevive à resposta.

**Acceptance Scenarios**:

1. **Given** auditoria indisponível, **When** executar, **Then** rollback da operação; sem job AWX.
2. **Given** 403 de segregação, **When** recusar, **Then** evento `automation.execution.denied` gravado.
3. **Given** callback, **When** persistir resultado, **Then** parâmetros mascarados; zero segredos.

### User Story 8 — Limites de escrita por fornecedor (Priority: P0)

Como **administrador**, quero allowlist de classes de escrita por fornecedor (deny-by-default), para
que um playbook Cisco não dispare comandos Juniper nem classe não autorizada.

**Independent Test**: playbook `cisco_ios` + classe `routing` ausente na allowlist do par → recusa;
classe `acl` autorizada → segue.

**Acceptance Scenarios**:

1. **Given** limite vazio para o fornecedor, **When** executar, **Then** 409 `limite_fornecedor`.
2. **Given** classe autorizada, **When** pré-validar, **Then** cobre.
3. **Given** ambiguidade de política, **When** avaliar, **Then** negar + `policy_conflict` (ADR-0020).

---

## Requirements *(mandatory)*

### Functional

- **FR-090**: Catálogo versionado de playbooks tipados (identificador, tipo, plataformas, risco,
  parâmetros JSON Schema, pré/pós-checagens, `rollback_declared`).
- **FR-091**: `POST /api/automacao/planos/{id}/executar` somente para plano `aprovado` não expirado
  de execução, playbook ativo, janela conforme D-5-B-03 e pré-checagens ok.
- **FR-092**: Cancelar job não iniciado; job em execução segue capacidade segura do AWX e reporta
  estado real (PRD §5).
- **FR-093**: Janela de mudança com período, justificativa, risco abrangido e referência ao plano de
  rollback. Ticket/ITSM **fora de escopo**.
- **FR-094**: Pré-checagens obrigatórias antes de escrita: RBAC, tenant, ambiente ativo, alvo, allowlist
  (ADR-0020), backup recente, limites de fornecedor, parâmetros do playbook.
- **FR-095**: Pós-checagens do playbook; resultado e evidência (diff/backup quando aplicável) na trilha.
- **FR-096**: Rollback só via playbook declarado; execução de compensação ligada à original.
- **FR-097**: Limites de escrita por fornecedor persistidos no par org+ambiente; deny-by-default.
- **FR-098**: Segregação de funções na execução conforme D-5-B-01 e D-5-B-02; autoexecução negada.
- **FR-099**: Status de execução derivado do job AWX + callbacks autenticados; execução parcial
  reportada como parcial.
- **FR-100**: Toda transição crítica (disparo, deny, cancel, callback, rollback) na mesma transação
  que `recordAudit`; falha de auditoria reverte a operação.
- **FR-101**: Isolamento RLS: org A não lê nem age sobre catálogo, janelas, execuções ou limites da B
  (id direto, busca, contagem, exportação).
- **FR-102**: Correlação ponta a ponta: `plan_id`, `execution_id`, `awx_job_id`, `correlation_id`.

### Security / Non-functional

- **SR-090**: Worker sem driver PostgreSQL, sem token OpenBao, sem variável de cofre, sem rota para
  planos/execuções (ADR-0010, ADR-0030).
- **SR-091**: Sem LLM real; mock do Corte A permanece. Sem tool-use livre.
- **SR-092**: Sem integração de tickets/ITSM. Sem W5/W6 do Incremento 4.1 (hardening de produção).
- **SR-093**: Auditoria fail-closed (Constitution III, ADR-0008). Negativa de autorização sobrevive.
- **SR-094**: Escrita em equipamento **somente** via AWX + playbook catalogado (ADR-0029, ADR-0032).
- **SR-095**: Allowlist em três camadas (ADR-0020) + limites por fornecedor; conflito → negar.
- **SR-096**: Segredo nunca em log, resposta, trilha, extra_vars persistidos ou tela. Secret-bridge
  nomeado (ADR-0016); AWX não vira segundo cofre (ADR-0032).
- **SR-097**: Mensagem de erro descreve a **regra**, nunca o valor recebido.
- **SR-098**: IA MUST NOT disparar escrita (Constitution V).
- **SR-099**: Callbacks AWX autenticados por identidade interna; `org_id` solto no corpo é ignorado.
- **SR-100**: Piso 90% em módulos novos de execução (`lib/automacao` estendido); piso sem gate não é piso.

### Success criteria

- **SC-090**: Nenhum caminho de código dispara escrita sem plano `aprovado` + playbook catalogado +
  pré-checagens.
- **SC-091**: Autoexecução/autosegregação violada → 403 + evento auditado em qualquer ambiente.
- **SC-092**: Fora da janela → 409 `fora_da_janela` + auditoria (D-5-B-03 **A**); exceção rollback automático pós-falha.
- **SC-093**: Falha de auditoria no disparo → zero job AWX criado.
- **SC-094**: Isolamento A vs B em catálogo, execução, janela e limites (id, lista, contagem, export).
- **SC-095**: Execução parcial nunca serializada como `sucesso`.
- **SC-096**: Risco alto sem `rollback_declared` não entra no catálogo.
- **SC-097**: Classe de comando fora do limite do fornecedor → 409 `limite_fornecedor`.
- **SC-098**: Worker inspecionado: sem import de PG/OpenBao; testes de fronteira passam (ADR-0030).
- **SC-099**: `gitleaks` zero; varredura de preview/evidência sem segredo nem config bruta de credencial.
- **SC-100**: Contrato v2 e matriz sem célula vazia; rota sem permissão é rota morta.

---

## Fora de escopo

- LLM real / tool-use livre (permanece mock ADR-0024).
- Integração com sistema de tickets / ITSM (PRD §9 — incremento futuro).
- W5/W6 do Incremento 4.1 (hardening de produção: `netops_owner`, INPUT em bridge de dados).
- Batfish como gate obrigatório (PRD §6 é P1; pré-checagens deste corte = playbook + allowlist
  + backup recente — D-5-B-07 **A**).
- Motor de execução alternativo (Rundeck, Nornir de escrita no worker).
- Autoaprovação, execução autônoma por IA, playbooks ad hoc não catalogados.
- Vendors/classes além do piloto (`cisco_ios_xe`/`vlan`, `fortios`/`firewall_policy`).
- Ampliar ADRs 0029–0032 sem nova decisão PM.

---

## Decisões PM (D-5-B-01 …) — **APROVADAS** (2026-09-11 · Ricardo)

Implementação de código / AWX / Compose permanece **bloqueada** até autorização explícita do PM
para o pacote W5-CorteB. Ver `plan.md` e `tasks.md`.

| ID | Decisão aprovada |
|----|------------------|
| D-5-B-01 | **A** — somente `gestor` e `admin_plataforma` disparam `executar` |
| D-5-B-02 | **B** — executor ≠ solicitante do plano; aprovador **pode** executar |
| D-5-B-03 | **A** — fora da janela → `409 fora_da_janela`. **Exceção**: rollback automático já declarado, após falha de pós-validação de execução ativa, pode ocorrer fora da janela |
| D-5-B-04 | **C** — rollback conforme política declarada no playbook |
| D-5-B-05 | **A** — somente `admin_plataforma` publica o catálogo |
| D-5-B-06 | Piloto fechado: `cisco_ios_xe` + classe `vlan`; `fortios` + classe `firewall_policy`. Nenhum outro vendor/classe |
| D-5-B-07 | **A** — pré-validação = playbook catalogado + allowlist + backup recente |
| D-5-B-08 | Timeout job AWX **30 min**; retenção de evidências **90 dias** |
| D-5-B-09 | **A** — AWX dedicado à instalação; callback mTLS + claim |
| D-5-B-10 | **A** — OpenBao como SoT; secret-bridge somente no launch |

---

## Rastreabilidade

- PRD §5 Automações controladas, §9 Governança (janela, trilha, risco). Referência histórica Corte A a §8.4.
- Constitution I (segredos), III (auditoria), V (humano no circuito), VI (correlação).
- ADR-0028 (pipeline Corte A); ADR-0010, ADR-0020, ADR-0008, ADR-0016; ADRs 0029–0032 **aprovados**.
- Backlog Incremento 5 / Corte B — implementação sob autorização explícita.

---

## Assumptions

- Corte A na linha de produto com estados até `aprovado` (execução parte daí).
- AWX é dependência de infraestrutura **nova**; Compose/AWX só após autorização de W6-CorteB.
- VM Linux é obrigatória para gates de Compose/mTLS/AWX de integração; Mac local cobre unidade/contrato/lint.
- Nenhum IP, senha, token ou hostname de laboratório entra nestes artefatos.
- Nomenclatura: **W5–W8-CorteB** ≠ W5/W6 do Incremento 4.1 (B-017). W5-Inc41 permanece bloqueado até T781.