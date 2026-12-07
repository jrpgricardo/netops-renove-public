# Feature Specification: AWX Real para Execução Governada de Mudanças

**Status**: ✅ APROVADO PARA IMPLEMENTAÇÃO — PM Ricardo, 2026-09-13 · **Data**: 2026-09-13
· **Versão**: 1.0
**Branch**: `feature/awx-real-execucao-governada`
**Dependência**: Incremento 5 / Corte B (`specs/0043-automacao-governada-corte-b/`) **implementado**
com motor AWX via **mock HTTP**. Tag de referência: `v5-automacao-governada-mock`.
**Artefatos deste marco**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `quickstart.md`,
`tasks.md`, `contracts/api-automacao-governada-v3.yaml`, `contracts/permission-matrix.md`
(**sem células `?`**), `checklists/requirements.md`, `checklists/quality.md`,
ADRs 0033–0036 (**✅ Aprovados**, PM Ricardo, 2026-09-13).

> D-6-01…12 **respondidas e aprovadas como A** pelo PM Ricardo em 2026-09-13. T1018
> **autorizado**: o pacote **W1-AwxReal** (Compose de laboratório, PKI, registro de
> instância, saúde) está liberado para implementação. Firewall (D-6-08) permanece com a
> ressalva já registrada nas ADRs: aplicação da allowlist temporária de lab exige
> autorização **nomeada** em separado antes de tocar `nftables`.

---

## Visão

Transformar o AWX mock do Corte B em **execução real governada**, num AWX **dedicado por
instalação**, inicialmente **sem nenhum equipamento de produção**.

O Corte B já entrega a governança de produto: plano `aprovado`, catálogo tipado, janela,
pré-check (playbook + allowlist + backup), secret-bridge no launch, callback mTLS+claim,
pós-check, estado parcial, rollback catalogado, limites deny-by-default e auditoria fail-closed.
O que falta é o **motor verdadeiro**: instância AWX, project/job templates homologados,
inventário controlado e simuladores que aceitam a mesma API que o cliente `awx-client.ts`
já chama.

IA e automação MUST NOT disparar escrita autonomamente (Constitution V). O AWX **não** decide
autorização de produto: só executa o job template já autorizado pela web.

Estágios deste incremento (após `aprovado` + pré-check do Corte B):

1. Verificar que o AWX da instalação está alinhado ao catálogo (template, hash, inventário lab).
2. Recusar alvo que não seja simulador/laboratório homologado (`alvo_nao_laboratorio`).
3. Disparar launch **real** (Tower API v2) depois de RBAC, aprovação, janela, allowlist, backup
   e limite de fornecedor.
4. Receber callback **real** do serviço AWX (mTLS + claim); ignorar `org_id` no corpo.
5. Pós-validar, reportar parcial, oferecer/executar rollback catalogado.
6. Persistir trilha fail-closed; evidências e runbooks do piloto.

---

## Dependências

| Dependência | Estado exigido |
|-------------|----------------|
| Incremento 5 / Corte B (0043) | Implementado em `main` (mock HTTP; sem Compose AWX) |
| ADRs 0028–0032 | Aprovados — **não reabrir** sem nova decisão PM |
| ADR-0010 / ADR-0030 | Worker sem PostgreSQL, OpenBao ou AWX |
| ADR-0016 / D-5-B-10 | Secret-bridge nomeado; OpenBao SoT; AWX não é cofre |
| ADR-0020 | Três camadas de destino + deny-by-default |
| Incremento 2 | Cadastro, validação e allowlist de dispositivos |
| Simuladores de dispositivo | FortiOS já existe; IOS-XE VLAN precisa ser especificada neste marco |
| Incremento 4.1 W5/W6 | **Fora**. B-017 / T781 permanecem bloqueados |

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — AWX dedicado de laboratório (Priority: P0)

Como **administrador da plataforma**, quero uma instância AWX **só desta instalação**, isolada
do stack de produção e sem rota para redes de clientes, para que o motor de escrita não
compartilhe tenancy nem credenciais com outro ambiente.

**Independent Test**: healthcheck autenticado vê uma instância; ausência de `AWX_BASE_URL` /
token falha fechada (`awx_nao_configurado`); o Compose de laboratório **não** sobe no
`docker-compose.yml` de produção.

**Acceptance Scenarios**:

1. **Given** instalação com AWX de laboratório pinado, **When** `GET /api/automacao/awx/saude`,
   **Then** devolve `alinhado` ou `desalinhado` sem token, senha ou URL com credencial.
2. **Given** AWX indisponível, **When** executar plano aprovado, **Then** `motor_indisponivel`,
   plano permanece `aprovado`, zero job (herda SC-093).
3. **Given** o stack de produção, **When** inspecionar Compose publicado, **Then** não há
   serviço AWX acoplado ao caminho de runtime do cliente.

### User Story 2 — Inventário e job templates controlados (Priority: P0)

Como **administrador da plataforma**, quero que só hosts de laboratório homologados e só job
templates do catálogo NetOps existam no AWX do piloto, para impedir drift e CLI livre.

**Independent Test**: launch contra template ausente do catálogo → `playbook_nao_catalogado`;
host fora do inventário lab → `alvo_nao_laboratorio`; hash do playbook divergente → `awx_drift`.

**Acceptance Scenarios**:

1. **Given** job template no AWX sem linha em `automation_playbook`, **When** executar,
   **Then** 409 `playbook_nao_catalogado` e evento auditado.
2. **Given** dispositivo de produção (ou host sem classe lab), **When** pré-check,
   **Then** 409 `alvo_nao_laboratorio` — mesmo com allowlist de destino válida.
3. **Given** conteúdo do project AWX diferente do `content_hash` homologado, **When** alinhar,
   **Then** `awx_drift` e launch recusado.

### User Story 3 — Catálogo operacional tipado (Priority: P0)

Como **engenheiro**, quero dois playbooks homologados — **Cisco IOS-XE VLAN** e **FortiOS
`firewall_policy`** — com esquema, pré/pós, risco e rollback declarado, para que ninguém
execute comando solto.

**Independent Test**: publicação fora do par piloto → 422; playbook de risco alto sem
`rollback_declared` → 422 (herda SC-096); parâmetros fora do JSON Schema → 422.

**Acceptance Scenarios**:

1. **Given** playbook `vlan` em `cisco_ios_xe` com schema (vlan_id, name, state), **When**
   publicado por `admin_plataforma`, **Then** fica ativo só no par org+ambiente.
2. **Given** playbook `firewall_policy` em `fortios` com schema (policyid, action, src, dst,
   service, status), **When** publicado, **Then** `any/any/all` sem justificativa de risco
   **não** entra no schema de piloto.
3. **Given** vendor/classe fora de D-5-B-06, **When** publicar, **Then** 422
   `fora_do_piloto`.

### User Story 4 — Launch real só depois da governança (Priority: P0)

Como **gestor**, quero que o launch HTTP real ocorra **somente** depois de RBAC, plano
`aprovado`, executor ≠ solicitante, janela, allowlist ADR-0020, limite de fornecedor, backup
recente e alinhamento AWX, para que o motor não vire atalho.

**Independent Test**: omitir qualquer guarda → recusa; ordem das guardas é a do Corte B
(`executePlan` → `runPrecheck` → `tentarLaunchAwx`); o cliente deixa de ser substituído por
servidor em memória nos testes de laboratório.

**Acceptance Scenarios**:

1. **Given** todas as guardas ok e AWX de lab saudável, **When** `POST .../executar`,
   **Then** o `awx_job_id` e `automation.execution.started` são persistidos juntos na transação de desfecho, depois do HTTP externo.
2. **Given** solicitante tenta executar o próprio plano, **When** executar, **Then** 403
   `segregacao_funcoes` auditado (D-5-B-02).
3. **Given** segredo de equipamento, **When** launch, **Then** valor só em
   `credential_injection` em memória; `extra_vars` persistidos e trilha passam em
   `semSegredo()`.

### User Story 5 — Callback real por mTLS e claim (Priority: P0)

Como **administrador**, quero que o AWX de laboratório notifique a web com a **mesma**
identidade de serviço já especificada (D-5-B-09), para que um POST anônimo não mude estado.

**Independent Test**: callback sem certificado de serviço ou claim inválida → 401/403 e
execução inalterada; `org_id` no JSON é ignorado (SR-099).

**Acceptance Scenarios**:

1. **Given** job concluído no AWX lab, **When** callback mTLS+claim válido, **Then**
   `aplicarCallbackAwx` atualiza execução e plano.
2. **Given** corpo com `org_id` de outra organização, **When** callback, **Then** o escopo
   vem só da claim/`set_config`; org B não é afetada.
3. **Given** replay do mesmo `awx_job_id`+estado, **When** callback, **Then** idempotente
   (sem segunda transição crítica).

### User Story 6 — Pós-validação, parcial e rollback catalogado (Priority: P0)

Como **gestor**, quero ver o estado real do job (incluindo parcial) e reverter só pelo
playbook de compensação, contra **simuladores**, para não mascarar falha nem improvisar CLI.

**Independent Test**: job que altera 1 de 2 VLANs → `sucesso_parcial`; rollback humano só
com `rollback_mode=humano`; automático só nas condições do catálogo (ADR-0031).

**Acceptance Scenarios**:

1. **Given** simulador FortiOS aplica 1 de 2 policies, **When** pós-check, **Then**
   `sucesso_parcial` e alvos discriminados; nunca `sucesso`.
2. **Given** pós-check falha e `rollback_mode=automatico`, **When** callback, **Then**
   a transação do callback confirma `pos_checagem_falhou` e a intenção de compensação
   (`pendente`, uma por execução de ida) juntas, antes do HTTP. A compensação catalogada
   (exceção de janela D-5-B-03) corre fora dessa transação e é auditada. Intenção ainda
   `pendente` pode ser retomada após interrupção. Isso não é entrega exatamente uma vez
   e não há reconciliador geral do AWX.
3. **Given** playbook sem rollback, **When** `POST .../rollback`, **Then** 409
   `rollback_indisponivel`.
4. **Given** rollback autorizado, **When** o launch HTTP da compensação, **Then** a
   execução de compensação já está persistida e a ida deixa `pos_checagem_falhou` antes
   do HTTP; `awx_job_id` e `automation.rollback.started` são gravados juntos na transação
   de desfecho, depois do HTTP externo. Não grava `rollback_concluido` nesse passo.
   Implementação coberta por teste local; não é validação live contra AWX. Timeout ou
   resposta inconclusiva permanece `launch_incerto` e não é encerrado pelo job de 30 minutos.
5. **Given** a tentativa externa já foi registrada ou o launch ficou `resultado_incerto`,
   **When** o processo reinicia ou o callback da mesma ida se repete, **Then** não há
   segundo launch. Um callback posterior da compensação pode marcar `launch_confirmado`
   sem reabrir execução terminal.
6. **Given** execução com intenção de rollback no par ativo, **When** `GET .../execucoes/{id}`,
   **Then** a resposta inclui estado, timestamps, execução de origem, compensação quando
   houver exatamente uma, `correlation_id` e diagnóstico sanitizado. Outro par não lê a
   linha. A resposta não traz segredo nem payload.
7. **Given** a tela da execução mostra `tentativa_iniciada` ou `resultado_incerto`,
   **Then** informa que o envio não foi confirmado e que um novo launch automático
   está bloqueado. Não oferece retry nem trata a intenção persistida como sucesso.
8. **Given** intenções sem desfecho no par ativo, **When** `GET .../execucoes`,
   **Then** a lista traz contagem e timestamps por estado (`pendente`,
   `tentativa_iniciada`, `resultado_incerto`). Não há limiar de atraso, evento
   de auditoria a cada leitura, mudança de estado nem novo launch.
9. **Given** uma única compensação com `awx_job_id` gravado pela plataforma, no
   mesmo par da intenção e da execução de origem, **When** `GET /api/v2/jobs/{id}/`
   devolve esse mesmo id e `extra_vars.execution_id` igual ao id da compensação,
   **Then** a intenção pode ir a `launch_confirmado` sem alterar a execução e sem
   declarar o rollback concluído. Sem `awx_job_id`, sem `execution_id` no job,
   404, resposta ambígua, id divergente ou AWX indisponível, o estado permanece
   e o diagnóstico continua o da incerteza. Coincidência do número do job não
   basta. Ausência de `awx_job_id` não tem resolução automática. Ausência na
   consulta não prova que o launch não ocorreu. Não há POST, busca por nome,
   horário, correlation_id ou job mais recente.

### User Story 7 — Laboratório e simuladores antes de hardware (Priority: P0)

Como **operador de validação**, quero exercitar IOS-XE VLAN e FortiOS policy **só** em
simuladores (e, se o PM autorizar depois, hardware de bancada isolado), para não tocar
produção neste incremento.

**Independent Test**: suíte Compose de laboratório sobe AWX + simuladores; nenhum teste
deste incremento aponta inventário de cliente.

**Acceptance Scenarios**:

1. **Given** simulador FortiOS existente e simulador IOS-XE VLAN do incremento, **When**
   E2E de laboratório, **Then** ida + pós-check + rollback passam sem host de produção.
2. **Given** dispositivo sem `lab_class`, **When** executar, **Then** 409
   `alvo_nao_laboratorio`.
3. **Given** hardware de bancada, **When** ainda não houver decisão D-6-09 **A** cumprida,
   **Then** permanece fora de escopo.

### User Story 8 — Piloto, evidências e runbooks (Priority: P1)

Como **responsável pelo produto**, quero critérios objetivos de piloto, evidência
sanitizada e runbooks de rollback/incidente, para decidir se o próximo marco pode falar
com hardware real.

**Independent Test**: checklist de evidência preenchido sem IPs, senhas ou tokens;
runbook de “AWX caiu” e “drift detectado” existe e foi ensaiado em laboratório.

**Acceptance Scenarios**:

1. **Given** N execuções verdes no lab (N = D-6-11), **When** revisar evidência,
   **Then** correlação `plan_id` + `execution_id` + `awx_job_id` está na trilha.
2. **Given** incidente de drift, **When** seguir o runbook, **Then** launch permanece
   recusado até realinhar o catálogo.
3. **Given** pedido para apontar AWX a equipamento de produção, **When** neste incremento,
   **Then** recusa documental — incremento futuro.

---

## Requirements *(mandatory)*

### Functional

- **FR-110**: Instância AWX dedicada por instalação, pinada em versão, declarada em registro
  sem segredo (`automation_awx_instance`).
- **FR-111**: Compose de laboratório **separado** do Compose de produção; não sobe no caminho
  de runtime do cliente.
- **FR-112**: Inventário AWX contém **somente** hosts de classe laboratório homologada.
- **FR-113**: Job template 1:1 com `automation_playbook`; template órfão não é executável.
- **FR-114**: Publicação exige `content_hash` do playbook Ansible + `awx_job_template_id`.
- **FR-115**: Gate de alinhamento (`GET .../alinhamento`): template existe, hash confere,
  inventário lab; divergência → `awx_drift`.
- **FR-116**: Launch real (Tower API v2) só após as guardas do Corte B **e** alinhamento.
- **FR-117**: Alvo sem `lab_class` homologada → 409 `alvo_nao_laboratorio`.
- **FR-118**: Catálogo operacional inicial: `cisco_ios_xe`/`vlan` e `fortios`/`firewall_policy`
  (D-5-B-06 inalterado).
- **FR-119**: Callback ponta a ponta com mTLS + claim do **serviço AWX**; replay idempotente.
- **FR-120**: Pós-validação e `sucesso_parcial` contra resultado real do job + simulador.
- **FR-121**: Rollback continua catalogado (ADR-0031); compensação também via AWX real.
- **FR-122**: `GET /api/automacao/awx/saude` sem eco de token/URL secreta.
- **FR-123**: Runbooks: subida do lab, drift, AWX indisponível, rollback, evidência de piloto.
- **FR-124**: Isolamento RLS do Corte B permanece; org A não vê instância/bindings da B.
- **FR-125**: Correlação ponta a ponta: `plan_id`, `execution_id`, `awx_job_id`,
  `correlation_id`, `content_hash`.

### Security / Non-functional

- **SR-110**: Worker permanece sem PG, OpenBao, AWX e sem tabelas `automation_*` (ADR-0030).
- **SR-111**: OpenBao continua a única fonte de credencial de equipamento (D-5-B-10).
  AWX MUST NOT acumular Machine/Network credential permanente do cliente.
- **SR-112**: Token de API do serviço AWX vive no cofre (ou injeção runtime não versionada);
  MUST NOT no repositório, na trilha ou na UI.
- **SR-113**: `credential_injection` só em memória no launch; `semSegredo()` no resultado.
- **SR-114**: Allowlist de host (camada 1) para AWX e simuladores é **lista temporária de
  laboratório**, distinta da allowlist de produção (ADR-0020). Sem curinga `0.0.0.0/0`.
- **SR-115**: Sem equipamento de produção neste incremento. Sem credencial real de cliente.
- **SR-116**: Sem LLM real, tickets/ITSM, W5/W6 do Incremento 4.1, vendors fora do piloto.
- **SR-117**: Auditoria fail-closed (ADR-0008) no launch real, callback real, deny de lab
  e registro de drift.
- **SR-118**: IA MUST NOT disparar escrita (Constitution V).
- **SR-119**: Mensagem de erro descreve a **regra**, nunca o valor recebido.
- **SR-120**: Piso 90% em `lib/automacao` (já declarado) e em módulos novos de alinhamento
  / saúde AWX; piso sem gate não é piso.
- **SR-121**: `gitleaks` zero; playbooks e fixtures sem senha, community string ou token.

### Success criteria

- **SC-110**: Nenhum launch real sem plano `aprovado` + playbook homologado + alinhamento
  + alvo lab + pré-checks do Corte B.
- **SC-111**: AWX down → zero job; plano `aprovado`.
- **SC-112**: Drift de template/hash → 409 `awx_drift` + evento; zero escrita.
- **SC-113**: Alvo fora do laboratório → 409 `alvo_nao_laboratorio`.
- **SC-114**: Callback sem mTLS/claim não altera execução.
- **SC-115**: Parcial nunca serializado como `sucesso` com job AWX vivo.
- **SC-116**: Worker: `test_no_automation_awx.py` continua verde.
- **SC-117**: Varredura de evidência/log/`extra_vars` sem segredo.
- **SC-118**: Contrato v3 + matriz sem célula `?`; rota nova sem permissão = rota morta.
- **SC-119**: E2E de laboratório (VM, após confirmação) cobre VLAN e `firewall_policy`
  ida + rollback em simuladores.
- **SC-120**: Runbooks e pasta de evidência sanitizada existentes antes de qualquer
  conversa sobre hardware real.

---

## Fora de escopo

- Equipamento de **produção** ou rede de cliente.
- Credenciais reais de cliente, tokens de produção, certificados de equipamento real.
- Hardware de bancada — salvo D-6-09 autorizar **depois** dos critérios de piloto.
- Vendors/classes além de `cisco_ios_xe`/`vlan` e `fortios`/`firewall_policy`.
- Cofre de credenciais nativo do AWX como SoT (reabre D-5-B-10 / ADR-0032).
- Worker como motor de escrita ou cliente AWX (reabre ADR-0030).
- LLM real, tool-use livre, tickets/ITSM.
- W5/W6 do Incremento 4.1 (`netops_owner`, bridge de dados).
- Batfish como gate obrigatório.
- HA/multi-AWX, AAP comercial, mesh de execution nodes além do necessário ao lab.
- Merge/push deste planejamento — só após pedido explícito.

---

## Decisões PM (D-6-01 … D-6-12) — **APROVADAS** (PM Ricardo, 2026-09-13)

Herdadas e **não reabertas** sem pedido: D-5-B-01…10 e ADRs 0028–0032.

Todas as doze decisões abaixo foram respondidas e aprovadas como **A** pelo PM Ricardo em
2026-09-13. Coluna "Decisão" substitui a antiga "Proposta".

| ID | Tema | Opções | Decisão |
|----|------|--------|----------|
| D-6-01 | Alvos deste incremento | **A** só simuladores · **B** sims + hardware de bancada · **C** incluir produção | **A — Aprovada** (2026-09-13) |
| D-6-02 | Onde mora o AWX de lab | **A** Compose separado (`docker-compose.awx-lab.yml`) · **B** mesmo `docker-compose.yml` de produção · **C** AWX fora do repo | **A — Aprovada** (2026-09-13) |
| D-6-03 | Inventário AWX | **A** estático, só simuladores, como código · **B** sync de todos os devices NetOps · **C** dinâmico sem gate | **A — Aprovada** (2026-09-13) |
| D-6-04 | SoT catálogo ↔ template | **A** NetOps SoT; AWX só engine; gate de drift · **B** web cria templates via API · **C** AWX é SoT | **A — Aprovada** (2026-09-13) |
| D-6-05 | Token de serviço AWX | **A** OpenBao + injeção runtime · **B** `.env` local não versionado · **C** token permanente na UI AWX sem rotação | **A — Aprovada** (2026-09-13) |
| D-6-06 | Credencial de equipamento no job | **A** `credential_injection` efêmero (já no cliente) · **B** plugin de credential AWX→OpenBao · **C** Machine credential permanente no AWX | **A — Aprovada** (2026-09-13) |
| D-6-07 | Quem homologa playbook Ansible | **A** só `admin_plataforma` + hash · **B** engenheiro publica · **C** qualquer operador AWX | **A — Aprovada** (2026-09-13) |
| D-6-08 | Firewall do host | **A** allowlist **temporária de lab** (AWX interno + sims) · **B** reusar allowlist de produção · **C** sem mudar firewall | **A — Aprovada** (2026-09-13); ação destrutiva/rede: aplicação em `nftables` só após autorização **nomeada** separada |
| D-6-09 | Quando abrir hardware | **A** incremento futuro após critérios SC-119/120 · **B** neste incremento se o lab passar · **C** nunca nesta linha | **A — Aprovada** (2026-09-13) |
| D-6-10 | Pós-check de leitura | **A** asserts no playbook + evidência NetOps · **B** worker de coleta (sem `automation_*`) · **C** SSH a partir da web | **A — Aprovada** (2026-09-13); B só se pré-check de backup já não cobrir |
| D-6-11 | Critério numérico de piloto | **A** 10 idas + 4 rollbacks verdes (2 por vendor) · **B** 3 execuções totais · **C** sem número | **A — Aprovada** (2026-09-13) |
| D-6-12 | Versão do AWX | **A** pin de imagem nomeada no ADR-0033 · **B** `latest` · **C** AAP comercial | **A — Aprovada** (2026-09-13); pin `netops/awx-lab-api:0.1.0` (ADR-0033) |

Autorização de **código/Compose** é **T1018 — autorizado** (PM Ricardo, 2026-09-13),
distinta destas doze decisões. W1-AwxReal liberado para implementação.

---

## Rastreabilidade

- PRD §5 Automações controladas, §9 Governança.
- Constitution I, II, III, IV, V, VI.
- ADR-0028 (pipeline); ADR-0029 (AWX engine); ADR-0030 (worker); ADR-0031 (rollback);
  ADR-0032 (allowlist fornecedor); ADR-0016 (secret-bridge); ADR-0008 (fail-closed);
  ADR-0020 (destino).
- ADRs 0033–0036 **✅ aprovados** neste marco (PM Ricardo, 2026-09-13).
- Backlog: B-017 / W5-Inc41 **não** entram; item B-029 (hardware real) aberto — D-6-09 = **A**.

---

## Assumptions

- `main` contém Corte B mock (`awx-client.ts` já fala Tower API v2).
- Nenhum IP, senha, token ou hostname de laboratório entra nestes artefatos.
- VM Linux só após confirmação explícita do usuário para gates Compose/mTLS/AWX.
- Nomenclatura: **W1–W4-AwxReal** ≠ W5/W6 do Incremento 4.1 e ≠ W5–W8-CorteB.
