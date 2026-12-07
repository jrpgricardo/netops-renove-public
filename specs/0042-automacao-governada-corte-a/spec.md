# Feature Specification: Automação Governada por IA — Corte A (Incremento 5)

**Status**: Aprovado pelo PM · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06 — decisões D-5-01 a D-5-07 incorporadas.
**Origem**: PRD-NetOps-MVP §5 (Automação controlada) + §8 (Assistente IA) + §9 (Governança)
**Pré-requisito**: Incremento 4.1 (`main` com mock LLM funcionando) concluído e integrado.

---

## Dependência

| Incremento | Relação |
|---|---|
| 1A.1–1A.2 | Auth, sessão, escopo — base de identidade e tenancy; papéis `admin_plataforma`, `gestor`, `engenheiro`, `analista_noc`, `leitor` |
| 1B–3A | Compose, worker, allowlist, secret-bridge |
| 4 / 4.1 | Copiloto somente-consulta; gateway LLM (ADR-0024); envelope auditoria (ADR-0026) |
| 5 (este) | Adiciona camada de automação governada **sem** LLM real, AWX nem escrita em equipamento |

**Artefatos deste marco**: `spec.md`, `plan.md`, `data-model.md`, `quickstart.md`, `tasks.md`,
`contracts/`, `checklists/`, ADR-0028 (aprovado).

---

## Decisões PM aprovadas (D-5-01 a D-5-07)

> Todas as decisões abaixo foram aprovadas pelo PM Ricardo em 2026-09-06.
> Não há questão pendente. Qualquer alteração futura a estas decisões requer novo ADR ou revisão
> de spec com aprovação explícita.

| ID | Decisão aprovada |
|----|-----------------|
| D-5-01 | **Propor plano**: papéis `engenheiro`, `gestor` e `admin_plataforma`. Papéis `analista_noc` e `leitor` não propõem. |
| D-5-02 | **Aprovar plano**: apenas `gestor` ou `admin_plataforma`. Solicitante ≠ aprovador (regra absoluta, sem exceção). |
| D-5-03 | **TTL de expiração**: 48 horas a partir da transição para `aguardando_aprovacao`; expiração é evento auditado. |
| D-5-04 | **Sem autoaprovação**: negada em todos os ambientes, incluindo `dev` e `sandbox`; não há bypass. |
| D-5-05 | **Preview**: linguagem operacional (pseudocomando legível ou diff humanizado); **sem** configuração bruta de equipamento. |
| D-5-06 | **Conflito impeditivo** (`severity = error`): bloqueia a transição para `aguardando_aprovacao`; o plano vai para `requer_revisao` e o solicitante deve submeter reanálise explícita. **Conflito de alerta** (`severity = warning`): registrado, mas não bloqueia; solicitante confirma ciência antes de enviar para aprovação. |
| D-5-07 | **Imutabilidade**: plano estruturado (`plan_structured`) é gravado na criação na mesma transação da auditoria e nunca sobrescrito. Regenerar o plano equivale a criar um novo plano (novo `id`); o plano original permanece no histórico. |

---

## Visão

O Corte A entrega o **pipeline de governança de automação** sem execução real: um operador de rede
descreve uma intenção em linguagem natural; o sistema verifica o contexto autorizado, detecta
conflitos, gera um plano estruturado e um preview em linguagem operacional, exige aprovação de um
perfil diferente do solicitante (`gestor` ou `admin_plataforma`), registra tudo em trilha
imutável fail-closed e para aí. Nenhum comando chega ao equipamento neste corte.

### Pipeline de 7 estágios (Corte A)

```
1. Intenção NL  →  2. Contexto autorizado  →  3. Impacto  →  4. Conflitos
→  5. Plano estruturado  →  6. Preview / diff operacional  →  7. Aprovação simulada + auditoria
```

- **Estágio 1**: texto livre recebido via `POST /api/automacao/planos`.
- **Estágio 2**: resolução do par org+ambiente ativo; RLS garante que só dispositivos do par autorizado entram no contexto.
- **Estágio 3**: análise de impacto calculada localmente contra estado Oxidized/inventário.
- **Estágio 4**: detecção de conflitos; cada conflito classificado como `error` (impeditivo) ou `warning` (alerta com reanálise).
- **Estágio 5**: plano estruturado gerado via LLM mock (ADR-0024); gravado como imutável na mesma transação da auditoria.
- **Estágio 6**: diff em linguagem operacional retornado via `GET /preview`; sem config bruta, sem segredo.
- **Estágio 7**: aprovação por `gestor` ou `admin_plataforma` diferente do solicitante; registrada fail-closed.

**O que o Corte A NÃO faz (restrições absolutas)**:
- Não conecta a AWX nem a qualquer engine de execução.
- Não escreve em nenhum equipamento de rede.
- Não usa LLM real (mantém mock, igual ao Inc 4).
- Não delega tool-use livre ao modelo de IA.
- Não autoriza nenhuma ação de execução, mesmo que aprovada.
- Não expõe configuração bruta de equipamento em nenhuma resposta de API.
- Não permite autoaprovação em nenhum ambiente.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Proposta em linguagem natural (Priority: P1)

> Como **engenheiro** (`engenheiro`), quero descrever uma intenção operacional em português
> ("bloquear acesso SSH ao switch de acesso da filial 03") e receber um plano estruturado com
> impacto estimado, alvo, parâmetros e aviso de conflito, para decidir se envio para aprovação.

**Dado** que o usuário tem papel `engenheiro`, `gestor` ou `admin_plataforma` (D-5-01);
**Quando** submete `POST /api/automacao/planos` com `intencao` em texto livre e `escopo_dispositivo`;
**Então** a API retorna `202 Accepted` com `plano_id`, estado `rascunho`, plano estruturado,
análise de impacto e lista de conflitos detectados (vazia ou não).

**Teste de isolamento**: dispositivo de org B não aparece no plano de org A (RLS).
**Teste de negativa**: `analista_noc` e `leitor` recebem `403` em `POST /api/automacao/planos`.

---

### User Story 2 — Preview em linguagem operacional (Priority: P1)

> Como engenheiro, quero visualizar o **diff operacional previsto** (antes/depois em linguagem
> humanizada — ex.: pseudocomando ou descrição de mudança) antes de enviar para aprovação.
> Não quero ver configuração bruta de equipamento.

**Dado** um plano em estado `rascunho` ou `aguardando_aprovacao`;
**Quando** chama `GET /api/automacao/planos/:id/preview`;
**Então** recebe preview em linguagem operacional: linhas adicionadas/removidas descritas em
termos de política e ação, impacto estimado e contexto de risco. Nenhum acesso ao equipamento
ocorre. Nenhum valor de segredo, credencial ou token aparece na resposta (D-5-05).

---

### User Story 3 — Aprovação por perfil diferente (Priority: P1)

> Como **gestor** (`gestor`), quero aprovar ou reprovar um plano submetido por outro usuário,
> garantindo que o solicitante nunca auto-aprova.

**Dado** um plano em estado `aguardando_aprovacao` criado por outro usuário;
**Quando** o gestor chama `POST /api/automacao/planos/:id/aprovar`;
**Então** o plano transita para `aprovado` com registro de aprovador, timestamp e justificativa na
trilha de auditoria imutável.

**Regra de segregação (D-5-02, D-5-04)**: se o solicitante tenta aprovar o próprio plano — em
qualquer ambiente, inclusive `dev` e `sandbox` — a API responde `403` com código
`auto_aprovacao_negada` e o evento é auditado independentemente do rollback.

---

### User Story 4 — Conflito impeditivo bloqueia; alerta exige reanálise (Priority: P1)

> Como sistema, quando o plano proposto colidir com o estado atual conhecido do dispositivo:
> — Se o conflito for impeditivo (`severity = error`), devo bloquear a aprovação e exigir reanálise.
> — Se o conflito for de alerta (`severity = warning`), devo registrá-lo e exigir confirmação explícita do solicitante.

**Cenário A — Conflito impeditivo (D-5-06)**:
**Dado** um conflito `severity = error` detectado;
**Quando** o pipeline completa a análise;
**Então** o plano transita para `requer_revisao`; `POST /planos/:id/aprovar` devolve `409` com
código `conflito_imperativo_pendente`; o solicitante deve submeter reanálise explícita.

**Cenário B — Conflito de alerta (D-5-06)**:
**Dado** conflitos apenas `severity = warning`;
**Quando** o pipeline completa a análise;
**Então** o plano fica em `rascunho` com `conflitos_detectados: true`; o solicitante deve
confirmar ciência (`POST /planos/:id/confirmar_ciencia`) antes de enviar para aprovação.

---

### User Story 5 — Auditoria fail-closed (Priority: P0)

> Como plataforma, toda operação sobre planos (criar, analisar, aprovar, reprovar, expirar)
> DEVE ser gravada na trilha de auditoria na **mesma transação**; se a auditoria falhar, a
> operação inteira é revertida.

**Dado** uma falha simulada no mecanismo de auditoria durante `POST /api/automacao/planos`;
**Quando** a transação tenta persistir o plano;
**Então** a operação é revertida, a API devolve `500` com código `erro_interno` (sem detalhe
interno), e o plano NÃO aparece em listagens subsequentes.

---

### User Story 6 — Expiração automática após 48h (Priority: P2)

> Como plataforma, planos que atingirem 48 horas em estado `aguardando_aprovacao` sem aprovação
> devem transitar automaticamente para `expirado`, com registro de auditoria e sem possibilidade
> de aprovação posterior (D-5-03).

**Dado** um plano que atingiu `expires_at` sem aprovação;
**Quando** o job de expiração executa;
**Então** o plano transita para `expirado`, a transição é auditada, e qualquer tentativa
subsequente de aprovar o plano devolve `409` com código `plano_expirado`.

---

### User Story 7 — Regeneração equivale a novo plano (Priority: P1)

> Como engenheiro, se precisar regenerar um plano (ex.: após resolver um conflito), devo criar
> um novo plano via `POST /api/automacao/planos`. O plano original permanece imutável no histórico.

**Dado** um plano existente em qualquer estado;
**Quando** o engenheiro quer uma nova versão;
**Então** deve submeter `POST /api/automacao/planos` (novo `id`); o plano original nunca é
sobrescrito (D-5-07); ambos aparecem no histórico de auditoria.

---

## Requirements *(mandatory)*

### Functional

| ID | Requisito |
|----|-----------|
| FR-080 | `POST /api/automacao/planos` — aceito apenas para papéis `engenheiro`, `gestor`, `admin_plataforma` (D-5-01); recebe intenção em linguagem natural + escopo de dispositivo; retorna `202` com `plano_id`, estado `rascunho`, plano estruturado, análise de impacto e lista de conflitos. |
| FR-081 | `GET /api/automacao/planos/:id/preview` — retorna diff em linguagem operacional (sem config bruta, sem segredo) (D-5-05); acessível a todos os papéis com leitura do plano. |
| FR-082 | `POST /api/automacao/planos/:id/aprovar` — restrito a `gestor` e `admin_plataforma` (D-5-02); exige aprovador ≠ solicitante em qualquer ambiente (D-5-04); registra auditoria na mesma transação. |
| FR-083 | `POST /api/automacao/planos/:id/reprovar` — restrito a `gestor` e `admin_plataforma` (D-5-02); registra justificativa na auditoria imutável. |
| FR-084 | Detecção de conflito no pipeline: conflito `error` → estado `requer_revisao` (bloqueia aprovação); conflito `warning` → registrado, exige confirmação de ciência antes de enviar para aprovação (D-5-06). |
| FR-085 | Job de expiração: planos `aguardando_aprovacao` expiram após 48h a partir da transição (`expires_at`); transição para `expirado` auditada (D-5-03). |
| FR-086 | Contexto autorizado: o plano acessa somente dispositivos e dados do par org+ambiente ativo do solicitante (RLS obrigatório). |
| FR-087 | Plano estruturado inclui: alvo, ação proposta, parâmetros, impacto estimado, risco, conflitos, timestamp de geração, referência ao solicitante (sem dado de segredo). |
| FR-088 | `POST /api/automacao/planos/:id/confirmar_ciencia` — solicitante confirma ciência de conflitos `warning` antes de enviar para aprovação; registrado na auditoria. |

### Security

| ID | Requisito |
|----|-----------|
| SR-080 | Nenhuma operação do pipeline de automação acessa diretamente OpenBao nem PostgreSQL do worker. O worker não tem caminho para ler planos. |
| SR-081 | Auto-aprovação é negada com `403` (`auto_aprovacao_negada`) em qualquer ambiente; evento de segurança auditado independentemente do resultado (D-5-04). |
| SR-082 | Preview MUST NOT incluir config bruta de equipamento, valor de segredo, credencial, token, senha ou certificado (D-5-05). |
| SR-083 | Toda operação de estado em plano (criar, analisar, aprovar, reprovar, expirar) falha fechada: se auditoria não puder ser gravada, a operação é revertida — modelo fail-closed (Constitution Princípio III). |
| SR-084 | Conflito `error` detectado NÃO pode ser silenciado por parâmetro de requisição. O estado `requer_revisao` exige reanálise explícita (D-5-06). |
| SR-085 | Plano em estado terminal (`expirado`, `reprovado`, `aprovado`, `cancelado`) NÃO aceita transição. Máquina de estados imposta por check constraint no banco. |
| SR-086 | Mensagens de erro ao cliente descrevem a regra, nunca o valor recebido nem detalhe interno. |
| SR-087 | `plan_structured` é imutável após criação; nenhum caminho de aplicação sobrescreve a coluna (D-5-07). Regenerar = novo plano com novo `id`. |

### Success criteria

| ID | Critério |
|----|---------|
| SC-080 | Plano criado, analisado, aprovado e reprovado com trilha de auditoria completa em todos os casos (incluindo falha injetada → rollback). |
| SC-081 | Tentativa de auto-aprovação resulta em `403` + evento de auditoria em qualquer ambiente. |
| SC-082 | Plano com conflito `error` nunca transita para `aguardando_aprovacao` sem reanálise explícita. Conflito `warning` exige confirmação de ciência. |
| SC-083 | Isolamento: dado de org B não aparece no plano de org A em nenhuma rota (RLS verificado em teste). |
| SC-084 | Nenhum valor de segredo nem config bruta presente em `preview` (varredura automática). |
| SC-085 | Cobertura unitária ≥ 90% nos módulos `lib/automacao` e `lib/planos` (piso declarado em `vitest.config.ts`). |
| SC-086 | Plano expirado após 48h: transição auditada, aprovação posterior bloqueada com `409`. |
| SC-087 | `plan_structured` nunca é sobrescrito após criação (constraint de banco verificado em teste). |

---

## Fora de escopo

- AWX, execução real, escrita em equipamento — qualquer neste corte.
- LLM real / DPA — mantém mock.
- Tool-use livre delegado ao modelo.
- Interface de UI (frontend) — somente API neste corte.
- Integração com sistema de tickets (mencionada no PRD §9; incremento futuro).
- Rollback automático de mudança aplicada (não aplicável — sem execução).
- Worker Python: sem driver PostgreSQL, sem token de cofre, sem acesso a planos.

---

## Rastreabilidade backlog

| Backlog | Relação |
|---------|---------|
| PRD §5 Automação controlada | Base funcional: playbook, aprovação, log |
| PRD §8 Assistente IA §8.4 Ação assistida | Intenção → plano → revisão humana |
| PRD §9 Governança §9.1–9.3 | Aprovação, gate de mudança, auditoria |
| ADR-0024 Gateway LLM | Mock mantido; gateway desacoplado aplica |
| ADR-0026 Envelope auditoria copiloto | Modelo de envelope reutilizado em planos |
| ADR-0028 Pipeline de automação governada | **Aprovado** — módulo interno `lib/automacao/` |
| Constitution Princípio V (Humano no Circuito) | Nenhuma ação sem aprovação humana |
| Constitution Princípio III (Auditoria Imutável) | Fail-closed em toda transição de estado |
