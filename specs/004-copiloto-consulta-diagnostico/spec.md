# Feature Specification: Copiloto IA de Consulta e Diagnóstico (Incremento 4)

**Feature Branch**: `004-copiloto-consulta-diagnostico`

**Created**: 2026-09-02

**Status**: Aprovada — decisões PM 2026-09-02 · **Branch alvo**: `feature/inc4-copiloto-consulta-diagnostico`

**Revisão**: 2026-09-02 — derivada do PRD §8 (Assistente de IA Renove), Constitution Princípios V–VII
e convergência dos incrementos 1–3A. Escopo 4: **consulta e diagnóstico somente-leitura** sobre
dados já persistidos na plataforma.

**Input**: "Copiloto IA que responde em português do Brasil sobre dispositivos, validações, descobertas,
alertas, conectores e reconciliação Nautobot; usa RBAC e escopo org/ambiente; exibe evidências e
correlation_id; diferencia fatos, inferências e indisponível; recomenda sem executar mudanças."

## Dependência dos incrementos anteriores

Este incremento **não é implementável isoladamente**. Consome:

| Incremento | O que o Copiloto lê |
|---|---|
| 1A.1 + 1A.2 | RBAC, escopo, auditoria, alertas, métricas, retenção |
| 1B | Conectores, verificações, estados ADR-0017 |
| 2 | Dispositivos, validações, descobertas, allowlist |
| 3A | Sync runs, candidatos, promoção, metadados Nautobot reconciliados |

**Pré-requisito**: `main` com tag `v3a-reconciliacao-nautobot`; migração 0028 aplicada nos ambientes
alvo; política de uso de IA externa aprovada pelo responsável pelo produto (fora deste repositório).

**Artefatos de planejamento**: `plan.md`, `data-model.md`, `tasks.md`, `ux-spec.md`, `contracts/`, ADR-0023–0026.

## Decisões PM (2026-09-02)

| Tema | Decisão |
|---|---|
| Retenção | **90 dias** fixos no MVP; descarte automatizado auditado; configurável por org — incremento futuro |
| Papel leitor | **Pode** usar Copiloto (`copilot.query`); limitado ao mesmo RBAC de domínio e escopo org/ambiente |
| Provedor LLM | Gateway desacoplado; adaptador **OpenAI-compatible** preparado; **mock no CI**; sem credencial real nem dados reais até DPA/contrato aprovado |
| Frescor | **> 24 h**: marcar desatualizado; recomendações só diagnóstico cauteloso. **> 7 dias**: indisponível para conclusões operacionais |
| Modelos locais | **Fora** do Incremento 4 |
| Escopo Copiloto | Estritamente somente consulta — sem tool-use livre, execução, mutação ou alteração de equipamento |

## Visão

O Copiloto é um **assistente de consulta** embutido na shell operacional. Traduz perguntas em
linguagem natural para consultas estruturadas autorizadas, sintetiza resposta em pt-BR e **nunca**
dispara mutação, leitura de cofre ou acesso worker.

| Papel | Comportamento |
|---|---|
| Operador | Pergunta sobre contexto do turno |
| Plataforma | Recupera somente dados permitidos pelo RBAC + RLS |
| Copiloto | Responde com fatos citados, inferências rotuladas, lacunas explícitas |
| Humano | Decide agir (fora do Copiloto) com base nas recomendações |

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Consulta sobre dispositivo e validação (Priority: P1)

Como **Analista NOC**, quero perguntar em português sobre um dispositivo (estado de validação,
última tentativa, descobertas, origem, vínculo Nautobot) para orientar o próximo passo sem abrir
cinco telas diferentes.

**Why this priority**: é o fluxo diário do turno; concentra valor imediato sobre dados Inc 2+3A.

**Independent Test**: usuário engenheiro pergunta "Por que o roteador X está inválido?"; resposta
lista fatos com `validation_attempt` e `device`; inferências rotuladas; sem segredo; correlation_id
visível.

**Acceptance Scenarios**:

1. **Given** dispositivo no escopo ativo e perfil com `device.read`, **When** pergunta sobre estado,
   **Then** resposta cita campos autorizados, `updated_at`/frescor e link interno ao registro.
2. **Given** perfil sem `device.raw_output.read`, **When** pergunta pede "mostre a saída SSH",
   **Then** resposta declara **indisponível** por permissão — sem vazar existência de output em outro
   tenant.
3. **Given** validação recente com veredito `invalid_credentials`, **When** pergunta causa,
   **Then** fato cita categoria sanitizada; inferência sugere rotação — rotulada como inferência.

---

### User Story 2 — Alertas e correlação operacional (Priority: P1)

Como **Gestor**, quero correlacionar alertas abertos com dispositivos e últimas validações no escopo
para priorizar fila.

**Independent Test**: pergunta sobre alertas críticos nas últimas 24 h; resposta lista alertas com
`alert.read`; correlaciona dispositivos quando ID resolvível; correlation_id da consulta auditado.

**Acceptance Scenarios**:

1. **Given** alertas no ambiente ativo, **When** pergunta "quais alertas críticos abertos?",
   **Then** lista com severidade, `first_seen_at`, estado — sem dados de org B.
2. **Given** alerta vinculável a dispositivo, **When** pede contexto, **Then** fatos de alerta +
   dispositivo com fontes separadas.

---

### User Story 3 — Conectores e reconciliação Nautobot (Priority: P1)

Como **Engenheiro**, quero perguntar sobre saúde de conectores, último sync e candidatos pendentes
para fechar reconciliação.

**Acceptance Scenarios**:

1. **Given** `sync.read`, **When** pergunta último sync de conector N, **Then** cita `sync_run` com
   resumo (importados, conflitos, erros).
2. **Given** candidatos pendentes, **When** pergunta fila, **Then** lista candidatos IP+site sem
   expor credencial ou URL interna não autorizada.
3. **Given** dispositivo `origin=nautobot_import`, **When** pergunta divergência estrutural,
   **Then** cita campos reconciliados permitidos (nome, site, serial, `nautobot_external_id`).

---

### User Story 4 — Diagnóstico com recomendações não executáveis (Priority: P2)

Como **Engenheiro**, quero um diagnóstico ordenado (hipóteses + próximos passos) quando dados
parciais existem, sem que o Copiloto execute validação, sync ou promoção.

**Acceptance Scenarios**:

1. **Given** dispositivo `not_validated` + conector `indisponivel`, **When** pede diagnóstico,
   **Then** recomendações são checklist textual (ex.: "verificar conector") — **sem** botões de
   ação ou chamadas mutáveis.
2. **Given** dado com `observed_at` > 24 h e ≤ 7 dias, **When** pede diagnóstico,
   **Then** banner desatualizado; inferências limitadas; recomendações cautelosas apenas.
3. **Given** dado com `observed_at` > 7 dias, **When** pede conclusão operacional,
   **Then** domínio em `unavailable[]` (`stale_data`) — sem inferência causal forte.

---

### User Story 5 — Leitor consulta escopo limitado (Priority: P2)

Como **Leitor**, quero usar o Copiloto para consulta no escopo ativo, recebendo apenas domínios que
meu perfil já pode ler (`device.read`, etc.).

**Acceptance Scenarios**:

1. **Given** leitor com `copilot.query` e `device.read`, **When** pergunta sobre dispositivo,
   **Then** resposta com fatos permitidos; domínios sem permissão em `unavailable[]`.
2. **Given** leitor **sem** `connector.read`, **When** pergunta sobre conector,
   **Then** indisponível por permissão — sem vazamento.

---

### User Story 6 — Negativa e trilha (Priority: P1)

Como **Auditor**, quero que toda consulta gere evento sanitizado com `correlation_id` reutilizável na
investigação.

**Acceptance Scenarios**:

1. **Given** consulta bem-sucedida, **When** resposta entregue, **Then** evento `copilot.query` na
   trilha com escopo, actor, correlation_id, domínios consultados — **sem** prompt completo nem
   segredo.
2. **Given** negação RBAC, **When** pergunta exige domínio proibido, **Then** negação auditada
   (`authz.denied` ou `copilot.query` outcome negado) sem vazar registro alheio.

---

## Requisitos funcionais

### Consulta e resposta

- **FR-001**: `POST /api/copilot/query` aceita pergunta em pt-BR (texto) e opcionalmente
  `conversation_id` para continuidade no escopo ativo.
- **FR-002**: Resposta estruturada contém: `answer` (markdown pt-BR), `facts[]`, `inferences[]`,
  `unavailable[]`, `sources[]`, `recommendations[]`, `correlation_id`, `data_freshness`.
- **FR-003**: Cada item em `facts[]` referencia `source` com `type`, `id`, `observed_at` e
  `permission` que autorizou a leitura.
- **FR-004**: Cada item em `inferences[]` declara `confidence` (`alta`|`media`|`baixa`) e
  `based_on[]` referenciando fatos ou outros IDs de fonte.
- **FR-005**: Cada item em `unavailable[]` declara `reason` (`permission_denied`|`not_found`|
  `stale_data`|`out_of_scope`|`policy`) — mensagem ao usuário em pt-BR.
- **FR-006**: `recommendations[]` são textos orientativos; **MUST NOT** incluir payloads executáveis
  (sem POST embutido, sem parâmetros de mutação).

### Recuperação de contexto

- **FR-007**: Orquestrador de consulta mapeia intenções para **retrievers** declarados (dispositivo,
  validação, descoberta, alerta, conector, sync, candidato, auditoria resumida).
- **FR-008**: Retriever só executa se `decide(principal, action)` permitir a ação exigida pelo
  catálogo de fontes (ver `data-model.md`).
- **FR-009**: Dados reconciliados Nautobot limitam-se a campos estruturais já persistidos em `device` /
  `sync_item` / `reconciliation_candidate` — sem chamada live ao Nautobot.
- **FR-010**: Saída bruta de validação só entra em contexto LLM se `device.raw_output.read` permitido
  **e** passar pipeline de redação (trechos categorizados, nunca dump integral por padrão).

### Conversa e histórico

- **FR-011**: `GET /api/copilot/conversations` lista conversas do usuário no escopo ativo (metadados
  sanitizados).
- **FR-012**: `GET /api/copilot/conversations/{id}` retorna mensagens sanitizadas (sem prompt bruto
  com PII/segredo).
- **FR-013**: Retenção MVP: conversas/mensagens **90 dias**; job de descarte automatizado com evento
  auditado (`copilot.retention.purge` ou processo administrativo documentado).

### Frescor e diagnóstico

- **FR-014**: Para cada fonte, calcular idade desde `observed_at`; propagar em `data_freshness`.
- **FR-015**: Idade **> 24 h e ≤ 7 dias**: marcar `staleWarning`; inferências no máximo `media`;
  recomendações prefixadas como diagnóstico cauteloso.
- **FR-016**: Idade **> 7 dias**: incluir em `unavailable[]` com `stale_data` para conclusões
  operacionais; fatos históricos permitidos com rótulo explícito de arquivo.

### Idioma e UX

- **FR-017**: Interface e respostas default **pt-BR**; termos técnicos de mercado preservados quando
  usados pelo operador.
- **FR-018**: UI distingue visualmente **Fato**, **Inferência** e **Indisponível** (rótulo textual +
  ícone/não só cor).

### Limites explícitos

- **FR-019**: Copiloto **MUST NOT** executar sync, validate, promote, resolve, rotate, archive ou
  qualquer rota mutável.
- **FR-020**: Copiloto **MUST NOT** ler OpenBao, Redis de segredo, worker mTLS com credencial,
  inventário live externo, nem usar **modelo local/on-prem**.
- **FR-021**: Copiloto **MUST NOT** usar tool-use livre — só retrievers/views allowlisted (ADR-0023).

## Requisitos de segurança

Norma detalhada: [contracts/security-requirements.md](./contracts/security-requirements.md).

- **SR-001**: `copilot.query` validado antes de retrieval ou LLM; RLS no par org/ambiente.
- **SR-002**: Retrievers deny-by-default; só allowlist versionada (`copilot_source_catalog`).
- **SR-003**: Chunk exige RBAC da fonte; negado → `unavailable[]` sem vazamento cross-tenant.
- **SR-004**: Sem import/call de `secret-bridge.ts` / `devices/secret-bridge.ts`; isolamento comprovado.
- **SR-005**: Sem disparo de escrita, rotas mutáveis ou worker.
- **SR-006**: RLS; pool sem BYPASSRLS; prompt injection recusado sanitizado.
- **SR-007**: Histórico: threads próprias (`copilot.conversation.read`).
- **SR-008**: Respostas citam origem, frescor, incerteza rotulada.
- **SR-009**: LLM recebe só payload redigido; adaptador OpenAI-compatible stub; mock no CI.
- **SR-010**: Redação obrigatória pré-LLM; falha aborta consulta.
- **SR-011**: `copilot.query` gravado **antes** do LLM; falha → 503, LLM não invocado.
- **SR-012**: Negativa RBAC → `authz.denied` sobrevive à resposta.
- **SR-013**: Teste isolamento org A/B.
- **SR-014**: Nenhum campo proibido em fixture de contexto LLM.
- **SR-015**: Retenção MVP **90 dias**; purge automatizado auditado; configurável por org — backlog B-022.

## Critérios de sucesso

- **SC-001**: 95% das perguntas de teste de aceitação (suite contratual) retornam ≥1 fato citado ou
  indisponível explícito — nunca resposta vazia silenciosa.
- **SC-002**: 100% dos casos negativos de isolamento (org/ambiente) não vazam identificador alheio.
- **SC-003**: 0 vazamentos de segredo em suite de redação + scan de fixtures (gitleaks + teste
  dedicado).
- **SC-004**: Tempo p95 de resposta ≤ 15 s com gateway LLM mockado em integração; meta produção
  definida no plano após piloto.
- **SC-005**: ≥ 80% dos evaluators internos classificam respostas piloto como "útil" ou "muito útil"
  (escala Likert, amostra ≥ 10 cenários).

## Limites de escopo (Incremento 4)

**Fora deste incremento**:

- Execução de validação, sync, promoção, playbooks AWX, backup Oxidized, diff de configuração.
- Indexação de documentação externa não governada (Confluence, PDFs) — incremento futuro.
- Ação assistida com formulário pré-preenchido (preparar POST) — incremento futuro alinhado ao PRD.
- Fine-tuning, hospedagem de modelo próprio ou **modelo local/on-prem**.
- Envio de dados reais a provedor LLM externo antes de DPA/contrato aprovado.
- Conexão a equipamentos reais ou simuladores no Copiloto.

## Critérios de aceite (marco)

1. Copiloto responde em pt-BR sobre dispositivo, validação, alerta, conector e sync no escopo ativo.
2. Evidências, fontes e `correlation_id` visíveis na UI e na API.
3. Fatos / inferências / indisponível distinguíveis.
4. Recomendações sem execução automática.
5. RBAC + RLS + auditoria fail-closed comprovados por testes.
6. Contrato v1-4 + matriz RBAC 4 publicados.
