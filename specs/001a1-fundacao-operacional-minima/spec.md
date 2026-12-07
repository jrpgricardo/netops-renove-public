# Feature Specification: Fundação Operacional Mínima (1A.1)

**Feature Branch**: `001a1-fundacao-operacional-minima`

**Created**: 2026-08-25

**Status**: Draft

**Revisão 4**: 2026-08-26 — o 1A foi dividido em **1A.1** e **1A.2** (ADR-0005 rev.4). Esta spec cobre
o **1A.1: fundação operacional mínima**, um vertical slice demonstrável. Fronteira com worker,
ingestão de auditoria, preflight, retenção operacional completa, sondagem da trilha, alertas e
controles avançados de disponibilidade migraram para
[`specs/001a2-endurecimento-fronteira`](../001a2-endurecimento-fronteira/spec.md).

**Consequência de escopo que vale destacar**: o 1A.1 **não tem worker**. A instalação são três
serviços — aplicação, banco e cofre — sem PKI interna e sem runtime Python.

**Input**: Incremento 1A.1 — Fundação operacional mínima: organização, ambiente e unidade operacional; autenticação; RBAC; isolamento multitenant/RLS; OpenBao e referências de credenciais; auditoria append-only mínima; interface administrativa mínima para validar login, escopo, permissões, referência de segredo e evento de auditoria; testes mínimos de segurança, isolamento e auditoria. Objetivo: entregar um vertical slice demonstrável de fundação segura.

## Por que este incremento existe sozinho

É o **vertical slice** da fundação: alguém entra na plataforma, é reconhecido, opera dentro de um
escopo que não vaza, referencia um segredo sem nunca vê-lo, e cada uma dessas ações deixa um registro
que ninguém consegue apagar. Tudo isso é demonstrável do login até a linha na trilha, com três
serviços e nenhuma peça de infraestrutura interna.

O que **não** está aqui é endurecimento: a fronteira autenticada com o worker, a sondagem de escrita
da trilha, os alertas e a retenção por tipo de dado. Isso é o 1A.2, e a separação é honesta — o 1A.1
entrega controles corretos, o 1A.2 os torna resilientes.

Uma garantia de segurança, porém, **não** foi adiada: a gravação do registro de auditoria acontece na
**mesma transação** da operação que ela registra (FR-047). Falha ao gravar reverte a operação. É falha
fechada obtida de graça, sem sondagem nem alerta, e sem ela o 1A.1 teria uma janela em que uma operação
crítica poderia ter sucesso sem deixar rastro.

## Alinhamento com o PRD

O PRD define a Fase 1 como fundação **mais** visibilidade dos conectores. **1A.1, 1A.2 e 1B juntos**
cobrem essa Fase 1: 1A.1 entrega a fundação operável, 1A.2 a endurece, 1B entrega o diagnóstico dos
conectores. A divisão é de sequenciamento, não de escopo — nada da Fase 1 foi descartado, e o PRD segue
intocado.

Sincronização de inventário, importação e backup continuam fora dos dois: pertencem ao Incremento 3.

## Convenção de numeração e o que saiu

Identificadores são **estáveis e nunca reutilizados** em toda a Fase 1. Cada requisito mantém o número
que tinha quando foi escrito, no documento para onde foi. As lacunas nesta spec são deliberadas.

| Faixa | Onde está |
|---|---|
| FR-001 a FR-016, FR-022 a FR-026, FR-036, FR-037, FR-040 | aqui (1A.1) |
| FR-047 | **novo** — auditoria na mesma transação da operação |
| FR-017 a FR-021, FR-032 a FR-035, FR-038, FR-039, FR-041 a FR-043 | [1A.2](../001a2-endurecimento-fronteira/spec.md) |
| FR-027 a FR-031, FR-044 a FR-046 | [1B](../001b-saude-conectores/spec.md) |
| SR-001 a SR-004, SR-007, SR-008, SR-010 a SR-014 | aqui |
| SR-005, SR-006, SR-009 | 1A.2 · SR-015 a SR-017 | 1B |
| SC-001 a SC-005, SC-009, SC-010, SC-019 | aqui |
| SC-006 a SC-008, SC-011, SC-012 | 1A.2 · SC-013 a SC-018 | 1B |

A linhagem até a spec unificada está nos commits `4f772e5`, `6439ae0` e `2e23e56`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Escopo, identidade e perfis (Priority: P1)

O Administrador da Plataforma recebe um cliente novo. Cria a organização e, dentro dela, os ambientes
em que a plataforma vai operar — produção, homologação, laboratório. Cadastra os usuários e atribui a
cada um o seu perfil **por ambiente**, porque quem é engenheiro no laboratório pode ser apenas leitor
em produção. Onde o cliente tem estrutura própria, registra as unidades operacionais.

**Why this priority**: é a fronteira de isolamento e o mecanismo de negação. Tudo o mais depende dela.

**Independent Test**: duas organizações, cada uma com dois ambientes e usuários distintos; nenhum
usuário de uma organização enxerga dado da outra, e nenhum usuário de um ambiente enxerga dado de
outro ambiente da mesma organização, por nenhum caminho — identificador direto, busca, filtro,
contagem ou exportação.

**Acceptance Scenarios**:

1. **Given** uma organização provisionada por script administrativo e um Administrador autenticado,
   **When** ele cria ambientes e atribui perfis em ambientes específicos, **Then** cada usuário acessa
   somente os ambientes em que recebeu perfil, e cada atribuição gera registro de auditoria.
2. **Given** um usuário Engenheiro no laboratório e Leitor em produção, **When** alterna entre os
   dois, **Then** a sessão no estado com escopo vale para exatamente um par organização e ambiente,
   as permissões efetivas e os dados listados mudam junto, e a troca é registrada.
2b. **Given** um usuário autenticado sem nenhum par elegível (org ativa + ambiente ativo), **When**
   conclui o login, **Then** a sessão permanece válida no estado **sem escopo** e a UI/API não
   revelam outras organizações (Incremento 4.1 / D2; FR-006 estado b).
3. **Given** um usuário com perfil apenas no laboratório, **When** consulta qualquer recurso, **Then**
   nada de produção é retornado nem inferível por contagem, sugestão de busca ou mensagem de erro.
4. **Given** um Leitor, **When** tenta qualquer ação de escrita, **Then** é negada, o recurso não é
   revelado e a negativa é registrada.
5. **Given** a organização com um único Administrador, **When** ele tenta remover ou rebaixar o
   próprio perfil de administração, **Then** a operação é recusada com explicação.
6. **Given** um usuário desativado com sessão em andamento, **When** a desativação ocorre, **Then** a
   sessão é encerrada imediatamente.
7. **Given** um cliente com estrutura própria, **When** o Administrador registra unidades
   operacionais, **Then** elas ficam disponíveis como busca e restrição de acesso, sem substituir o
   isolamento por ambiente.

---

### User Story 2 - Auditoria append-only mínima (Priority: P2)

Toda ação relevante fica registrada em uma trilha que ninguém consegue editar, e o registro é gravado
na **mesma transação** da ação — se um falha, os dois falham. O Gestor consulta e exporta por período.
Vencido o prazo de retenção padrão, o descarte acontece por processo administrativo fora da aplicação
e deixa na própria trilha a evidência do que saiu dela.

**Why this priority**: a trilha precisa existir desde a primeira ação, senão as ações da US1 nascem
sem registro. É o que torna a plataforma defensável em auditoria de cliente.

**Independent Test**: percorrer todas as operações expostas tentando alterar ou remover um registro e
confirmar que a operação não existe; forçar a falha da gravação e confirmar que a operação é revertida
junto; executar o descarte e confirmar o evento não descartável.

**Acceptance Scenarios**:

1. **Given** qualquer ação da lista de FR-012, **When** ela ocorre, **Then** há registro com ator,
   organização, ambiente, horário com fuso, ação, alvo, resultado, correlação e parâmetros mascarados.
2. **Given** qualquer perfil, **When** tenta alterar ou remover um registro, **Then** a operação não
   existe e não é oferecida.
3. **Given** um Gestor, **When** exporta a trilha de um período, **Then** recebe apenas eventos dos
   ambientes a que tem acesso, mascarados, e a exportação é ela própria registrada.
4. **Given** registros vencidos, **When** o processo administrativo de descarte roda, **Then** eles
   saem e um evento de descarte entra com período, quantidade, política, motivo, executor e data.
5. **Given** um evento de descarte, **When** seu próprio prazo venceria, **Then** ele não é elegível a
   descarte e permanece.
6. **Given** a trilha e a operação na mesma transação, **When** a gravação do registro falha por
   qualquer motivo, **Then** a operação inteira é revertida — não existe operação sem registro.
8. **Given** qualquer operação registrada, **When** a gravação do registro falha, **Then** a operação
   é revertida junto: registro e operação vivem ou morrem na mesma transação.

---

### User Story 3
---

### User Story 3 - Cofre e ciclo de vida de credenciais (Priority: P3)

O Engenheiro provisiona as credenciais de acesso do cliente. Informa apelido, tipo e o segredo — uma
única vez. A partir daí ninguém, nem ele mesmo, consegue ler o segredo: a plataforma exibe apenas
apelido, tipo, responsável e versão. Quando precisa mudar, rotaciona; quando vaza, revoga.

**Why this priority**: é o "seguro" do nome do produto e o pré-requisito do Incremento 2. Substitui
senha em planilha por referência controlada, com responsável, versão e histórico.

**Independent Test**: criar uma credencial de cada tipo e confirmar que o segredo não é recuperável
por nenhuma superfície; que o cofre nega caminho de outro ambiente; e que a auditoria do próprio cofre
não registra nenhuma leitura de valor originada da plataforma.

**Acceptance Scenarios**:

1. **Given** um Engenheiro, **When** cria uma credencial informando apelido, tipo e segredo, **Then**
   ela é salva por referência e a confirmação exibe apenas metadados — o segredo não é exibido nem
   retornado.
2. **Given** uma credencial existente, **When** qualquer perfil consulta, edita, lista ou exporta,
   **Then** o valor não aparece em nenhum desses caminhos, nem parcialmente.
3. **Given** um Analista de NOC, **When** tenta criar, rotacionar ou revogar, **Then** é negado e
   registrado.
4. **Given** uma credencial em uso, **When** é rotacionada, **Then** a versão é incrementada, a
   referência não muda e o evento é auditado sem conter o segredo antigo nem o novo.
5. **Given** uma credencial, **When** é revogada, **Then** deixa de ser selecionável para novos
   vínculos.
6. **Given** um token de política escopado ao laboratório, **When** tenta ler caminho de produção,
   **Then** o próprio cofre nega.

---


### Edge Cases

**Escopo**

- Organização criada sem nenhum ambiente: bloqueada; ao menos um é exigido antes de qualquer cadastro.
- Usuário com perfil em apenas um ambiente: os demais não aparecem no seletor e não são inferíveis.
- Unidade operacional arquivada com ativos associados: os ativos permanecem e ficam sem unidade.
- Organização suspensa com sessões ativas: as sessões são encerradas.
- Último Administrador tentando rebaixar o próprio perfil, e não apenas removê-lo: também recusado.

**Identidade e perfis**

- Login com identificador inexistente e com segredo incorreto: mensagens idênticas.
- Perfil alterado com sessão ativa: permissões efetivas revalidadas na requisição seguinte.
- Requisição chegando por proxy não declarado na lista de proxies confiáveis: a origem considerada é
  o endereço do socket, e o cabeçalho de encaminhamento é ignorado.

**Auditoria e retenção**

- Tentativa de editar ou excluir registro: a operação não existe; não é negativa, é ausência de rota.
- Descarte interrompido no meio: a trilha registra o que efetivamente saiu.
- Gravação do registro falhando com a operação já aplicada em memória: impossível por construção,
  porque as duas acontecem na mesma transação (FR-047).



**Cofre**

- Cofre indisponível na criação de credencial: a operação falha com estado próprio, distinto de
  política negada, e nada é gravado no banco.
- Tentativa de recuperar um segredo já gravado: a operação não existe; o caminho é rotacionar.
- Responsável por uma credencial desativado: a credencial permanece, sinalizada como sem responsável.



## Requirements *(mandatory)*

### Functional Requirements

#### Organização, ambiente e unidade operacional

- **FR-001**: Toda organização MUST ter nome, identificador e as políticas de retenção e de frescor
  que valem para ela. **No MVP on-premises, o provisionamento da organização inicial e do seu primeiro
  administrador ocorre por script administrativo sob o papel `owner`, fora da interface da
  aplicação**: `organization` está sob isolamento por par organização e ambiente, e a criação acontece
  antes de existir sessão que forneça esse par — não há escopo a fixar. O script MUST provisionar
  organização, ao menos um ambiente e um administrador na mesma transação, e MUST registrar o
  provisionamento na trilha da organização criada. A alteração das políticas de retenção MUST estar
  disponível pela aplicação ao Administrador. **A criação de organizações por interface ou API não
  pertence a este incremento**; quando entrar, exigirá requisitos próprios de inicialização, controle
  de acesso, auditoria e isolamento.
- **FR-002**: Sistema MUST permitir definir, dentro de cada organização, um ou mais ambientes, e MUST
  exigir ao menos um. O identificador curto (`slug`) de organização e de ambiente MUST ser imutável
  após a criação, porque compõe o caminho no cofre; o nome exibido permanece editável. Credencial, registro de auditoria e demais dados de domínio MUST estar associados
  a exatamente uma organização e a exatamente um ambiente dela.
- **FR-003**: Sistema MUST permitir registrar unidades operacionais dentro de uma organização e
  associá-las a credenciais. A unidade MUST ser utilizável como busca e como restrição
  adicional de acesso, e MUST NOT substituir o isolamento por organização e ambiente.
- **FR-004**: Toda leitura e toda escrita MUST ser filtradas pela organização e pelo ambiente ativos
  da sessão; Sistema MUST NOT oferecer consulta que atravesse organizações nem ambientes. Restrição
  por unidade operacional MUST ser aplicada em adição, nunca em substituição.

#### Autenticação e sessão

- **FR-005**: Sistema MUST autenticar usuários por identificador e segredo próprio da plataforma. Os
  parâmetros padrão, configuráveis por ambiente, são: comprimento mínimo de 12 caracteres; bloqueio
  temporário progressivo após 5 tentativas falhas consecutivas, com espera de 1, 2, 4 e 8 minutos e
  teto de 15 minutos; mensagem de falha idêntica para identificador inexistente e segredo incorreto.
- **FR-006**: Cada sessão autenticada MUST estar em um destes estados mutuamente exclusivos:
  (a) vinculada a **exatamente um** par organização ativa + ambiente ativo; ou
  (b) estado explícito **sem escopo**, com `active_org_id` e `active_env_id` **ambos NULL**, quando
  o usuário autenticado não possui nenhum par organização+ambiente elegível (Incremento 4.1 /
  decisão D2). A troca de escopo MUST ser explícita e registrada. Operações de produto que exigem
  escopo MUST recusar o estado (b) com código estável `sem_escopo` (não 401 de credencial).
  Ambientes **arquivados** e organizações **não ativas** MUST NOT entrar na lista de pares
  elegíveis do login nem do seletor.
- **FR-007**: Sistema MUST encerrar sessões por inatividade — padrão de 30 minutos, configurável por
  ambiente — e MUST aplicar duração máxima absoluta de 12 horas independentemente de atividade. Sistema
  MUST revogar imediatamente as sessões ativas de um usuário desativado.
- **FR-049**: A sessão MUST guardar apenas a identidade do usuário e, quando houver escopo ativo, o
  par organização e ambiente. No estado **sem escopo** (FR-006 b), o par MUST ser NULL. Perfil
  efetivo, estado da organização e restrição por unidade operacional MUST ser resolvidos do banco
  **a cada requisição**, nunca copiados para a sessão. Alteração de perfil, suspensão de
  organização e arquivamento de unidade MUST valer a partir da requisição seguinte, sem revogar a
  sessão — a janela de permissão obsoleta é de no máximo uma requisição, e não há estado derivado a
  invalidar.

#### Perfis e controle de acesso

- **FR-008**: Sistema MUST oferecer os perfis Administrador da Plataforma, Gestor, Engenheiro, Analista
  de NOC e Leitor, atribuídos por par organização e ambiente, permitindo perfis distintos em ambientes
  distintos.
- **FR-009**: Sistema MUST negar por padrão: uma ação só é permitida quando concedida explicitamente
  ao perfil do usuário na organização e no ambiente ativos.
- **FR-010**: Sistema MUST aplicar a matriz declarada em `contracts/rbac-matrix.md`, que é a fonte
  única. Ação ausente da matriz MUST ser negada para todos os perfis.
- **FR-011**: Apenas o Administrador da Plataforma MUST poder criar ambientes e unidades operacionais e
  atribuir ou remover perfis, e Sistema MUST recusar a operação que deixaria a organização sem nenhum
  Administrador da Plataforma em nenhum ambiente — incluindo o rebaixamento do próprio perfil.
- **FR-050**: Sistema MUST recusar o arquivamento de um ambiente que ainda tenha credencial ativa, e a
  desativação de um usuário que ainda seja responsável por credencial, apresentando a lista do que
  impede. A remoção da dependência MUST ser decisão explícita de quem administra — Sistema MUST NOT
  arquivar em cascata nem deixar credencial órfã em ambiente inacessível.

#### Trilha de auditoria, retenção e descarte

- **FR-012**: Sistema MUST registrar em trilha somente-adição, no mínimo: login bem-sucedido e falho,
  encerramento de sessão, troca de escopo ativo, criação e desativação de usuário, criação e
  arquivamento de ambiente e de unidade operacional, atribuição e remoção de perfil, negativa de
  autorização, criação, rotação e revogação de credencial, exportação de auditoria e descarte por
  retenção. Eventos originados fora do processo da aplicação entram no 1A.2.
- **FR-013**: Cada registro MUST conter ator, organização, ambiente, horário com fuso, ação, alvo,
  resultado, identificador de correlação e parâmetros mascarados. O mascaramento MUST usar **lista de
  permissão por ação**: cada ação auditável declara os campos que podem ser gravados, e todo o resto é
  descartado. Um campo não declarado MUST NOT chegar à trilha — a regra falha fechada, e esquecer de
  declarar algo omite, nunca vaza. O escopo de sistema, para eventos sem
  organização verificável, entra no 1A.2 junto com a ingestão que o exige.
- **FR-014**: Sistema MUST NOT expor nenhum caminho de aplicação que edite ou remova registro de
  auditoria, para nenhum perfil.
- **FR-015**: Gestor e Administrador MUST ser capazes de consultar e exportar a trilha por período,
  usuário, ação e ambiente, restrita aos ambientes a que têm acesso, e a exportação MUST ser ela
  própria registrada.
- **FR-016**: Registros MUST permanecer imutáveis durante o prazo de retenção padrão da organização.
  Vencido o prazo, o descarte MUST ocorrer apenas por processo administrativo autorizado, executado
  fora do caminho da aplicação, e MUST gerar um evento de descarte com período abrangido, quantidade,
  política aplicada, motivo, executor e data. O evento de descarte MUST ser imutável e MUST NOT ser
  elegível a descarte. A sobrescrita por tipo de dado e a retenção de dados operacionais são do 1A.2.


- **FR-047**: A gravação do registro de auditoria MUST ocorrer na **mesma transação** da operação que
  ela registra. Falha ao gravar o registro MUST reverter a operação inteira. Isto garante falha fechada
  por construção, sem sondagem nem alerta: não existe caminho em que uma operação crítica tenha sucesso
  e o registro dela não exista. A extensão dessa garantia a eventos originados fora do processo da
  aplicação pertence ao 1A.2.

- **FR-048**: A escrita transacional de auditoria MUST manter o percentil 95 das operações
  administrativas em **até 500 ms** sob a carga prevista para o piloto. Se o limite for excedido, a
  equipe MUST abrir um ADR avaliando otimização, particionamento ou fila durável — e MUST NOT remover
  a garantia de falha fechada de FR-047 para recuperar desempenho. A medição é registrada como linha
  de base desde a primeira entrega.

#### Cofre e ciclo de vida de credenciais

- **FR-022**: Administrador e Engenheiro MUST ser capazes de criar uma credencial informando apelido,
  tipo de autenticação e o segredo, em fluxo de escrita única.
- **FR-023**: Sistema MUST armazenar o segredo apenas como referência a cofre de segredos e MUST NOT
  persistir o valor em texto claro em nenhum armazenamento próprio.
- **FR-024**: Após a criação, Sistema MUST expor de uma credencial somente apelido, tipo, responsável,
  versão atual, data de criação, data da última rotação e estado.
- **FR-025**: Sistema MUST permitir rotacionar o segredo sem alterar a referência, incrementando a
  versão, e MUST permitir revogar a credencial, após o que ela deixa de ser selecionável para novos
  vínculos. Ambas MUST ser auditadas sem conter o segredo.
- **FR-051**: A revogação MUST ser **irreversível** e MUST destruir todas as versões do segredo no
  cofre. O registro da credencial permanece, com metadados e estado `revogada`, para a auditoria.
  Sistema MUST NOT oferecer reativação: uma credencial revogada que voltasse a funcionar esvaziaria a
  garantia que a palavra promete a quem a usa depois de um vazamento. A confirmação MUST ser explícita
  e advertir que não há desfazer.
- **FR-026**: Sistema MUST reconhecer os tipos de autenticação usuário e segredo por linha de comando
  remota, chave privada por linha de comando remota e token de acesso por interface de programação
  sobre canal cifrado. Neste incremento os tipos são catalogados e armazenados; o uso em conexão a
  equipamento pertence ao Incremento 2.



#### Observabilidade

- **FR-036**: Todo serviço MUST emitir logs estruturados sem segredos, cobrindo autenticação,
  autorização, operações de cofre, sondagem da trilha e recusas na fronteira interna.
- **FR-037**: Todo fluxo MUST carregar identificador de correlação no formato UUID versão 7,
  transportado no cabeçalho `X-Correlation-Id` e propagado até a trilha. Requisição sem identificador
  MUST receber um gerado, e o fato MUST ser registrado. A redação de segredos MUST ser aplicada também
  no log de exceção e no de transporte, e não apenas na resposta.
(FR-038, métricas com limiares, e FR-039, saúde como superfície de produto, pertencem ao 1A.2.)



#### Destinos autorizados — ponto de extensão

- **FR-040**: Sistema MUST declarar a lista de destinos autorizados por ambiente como **ponto de
  extensão versionado**, com o contrato de avaliação publicado em `contracts/allowlist-extension.md`,
  sem API, interface ou regra de avaliação neste incremento. A semântica, o serviço de avaliação e os
  pontos de aplicação pertencem ao Incremento 2, onde surge o primeiro consumidor.

### Requisitos de Segurança

- **SR-001**: Toda operação MUST ser escopada à organização e ao ambiente ativos da sessão; nenhum
  dado MUST ser acessível ou inferível entre organizações nem entre ambientes da mesma organização,
  incluindo por mensagens de erro, contagens, sugestões de busca e exportações.
- **SR-002**: O valor de uma credencial MUST NOT trafegar para a interface, respostas de leitura,
  registros de execução, mensagens de erro nem exportações, em nenhuma circunstância e para nenhum
  perfil.
- **SR-003**: As permissões MUST seguir mínimo privilégio conforme a matriz de FR-010; nenhum perfil
  MUST acumular permissão não declarada nela.
- **SR-004**: A trilha MUST ser somente-adição e imutável durante o prazo de retenção, sem caminho de
  edição ou remoção na aplicação. O descarte MUST seguir FR-016 e MUST NOT ser executado pelo caminho
  da aplicação. Nenhuma operação registrável MUST poder ter sucesso sem que seu registro exista, o que
  FR-047 garante pela transação compartilhada.

- **SR-007**: Chave privada, segredo e token MUST ser aceitos apenas no fluxo de criação de credencial
  dos perfis autorizados, em escrita única: informados uma vez e nunca mais legíveis. O caminho para
  mudar o segredo MUST ser rotação, nunca leitura.
- **SR-008**: **Nenhum componente deste incremento MUST ler o valor de um segredo.** A aplicação
  recebe o segredo uma única vez, na criação da credencial, e o **escreve** no cofre sem persistir cópia
  própria (FR-023) — a partir daí não existe caminho de leitura. Como não há aqui operação que
  autentique contra sistema externo, não existe motivo legítimo para materializar um segredo, e a
  ausência de leitura MUST ser verificável na trilha do próprio cofre. A permissão de leitura, restrita
  ao worker, entra no 1B.

- **SR-010**: Sistema MUST NOT permitir enumeração de usuários, organizações, ambientes, credenciais ou
  a partir de respostas de autenticação ou autorização, e MUST aplicar limite
  de requisições de 60 por minuto por usuário autenticado e 10 tentativas de autenticação por minuto
  por origem, ambos configuráveis por ambiente.
- **SR-011**: A **origem** de uma requisição MUST ser o endereço do socket, exceto quando a requisição
  chegar de um proxy declarado na lista de proxies confiáveis da instalação — nesse caso MUST ser o
  endereço do cliente extraído do cabeçalho de encaminhamento. Cabeçalho de encaminhamento vindo de
  origem não declarada MUST ser ignorado.
- **SR-012**: O segredo de acesso do usuário à plataforma MUST NOT ser recuperável por nenhum caminho;
  o único fluxo MUST ser a redefinição, registrada em auditoria.
- **SR-013**: Nenhuma sessão, token ou credencial de acesso à plataforma MUST conceder acesso a mais de
  uma organização nem a mais de um ambiente simultaneamente.
- **SR-014**: Negativas de autorização MUST ser registradas e MUST NOT revelar a existência, o
  identificador ou os atributos do recurso negado.

### Key Entities

- **Organização**: cliente que delimita o primeiro nível de isolamento e carrega as políticas de
  retenção e frescor. Exige ao menos um ambiente.
- **Ambiente**: recorte operacional dentro de uma organização e segundo nível de isolamento.
- **Unidade Operacional**: agrupamento opcional de ativos; busca e restrição adicional, não fronteira.
- **Usuário**, **Perfil**, **Sessão**: identidade, permissões por par organização e ambiente, e acesso
  autenticado vinculado a exatamente um par, com revogação imediata.
- **Credencial**: referência a segredo em cofre, exposta apenas por metadados e versão.
- **Política de Retenção**: prazo padrão da organização. Sobrescritas por tipo de dado pertencem ao
  1A.2.
- **Registro de Auditoria**: entrada somente-adição e imutável durante a retenção, com escopo de
  organização e ambiente, gravada na mesma transação da operação que registra.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Partindo de uma organização e de um primeiro administrador já provisionados por script
  administrativo (ver FR-001), um Administrador conclui o percurso completo do vertical slice —
  entrar, criar ambiente, cadastrar um usuário com perfil, provisionar uma credencial e ver os eventos
  correspondentes na trilha — em até 10 minutos. A jornada automatizada parte desse mesmo estado.
- **SC-002**: 100% das ações listadas em FR-012 produzem registro com ator, organização, ambiente,
  alvo, horário e resultado.
- **SC-003**: Nenhum registro de auditoria pode ser alterado ou removido por qualquer perfil,
  comprovado por teste que percorre todas as operações expostas; e o descarte por retenção sempre
  produz o evento correspondente, ele próprio não descartável.
- **SC-004**: Zero ocorrências de valor de credencial em telas, respostas, registros, mensagens de erro
  e exportações, comprovado por varredura automatizada de todas as superfícies.
- **SC-005**: 100% das tentativas de acesso a dados de outra organização, ou de outro ambiente da mesma
  organização, são negadas em teste de isolamento, incluindo identificador direto, busca, filtro,
  contagem e exportação.



- **SC-009**: **Zero** leituras de valor de segredo originadas pela plataforma na trilha do próprio
  cofre, em toda a execução da suíte — não há operação em 1A que legitimamente as produza.
- **SC-010**: A cobertura de testes atinge o piso declarado no plano, medido pelo método ali definido,
  e nenhuma entrega o reduz depois de atingido.
- **SC-019**: 100% das operações registráveis são revertidas quando a gravação do seu registro de
  auditoria falha, comprovado por teste que injeta falha na escrita da trilha e confirma que nenhuma
  operação sobreviveu sem registro.
- **SC-020**: O percentil 95 das operações administrativas permanece em até 500 ms sob a carga prevista
  para o piloto, com a medição registrada como linha de base. Exceder o limite abre ADR; **não**
  autoriza remover a garantia de FR-047.
- **SC-021**: 100% das tentativas de arquivar ambiente com credencial ativa, e de desativar usuário
  responsável por credencial, são recusadas com a lista do que impede; e 100% das revogações destroem
  todas as versões do segredo no cofre, comprovado por consulta ao próprio cofre após a operação.


## Limites de Escopo

Fora deste incremento:

- Fronteira autenticada com o worker, ingestão de auditoria de fora do processo, preflight, retenção
  por tipo de dado e de dados operacionais, sondagem de escrita da trilha, alertas, métricas com
  limiares e saúde como superfície de produto — **Incremento 1A.2**. Este incremento **não tem
  worker**: a instalação são três serviços.
- Conectores Nautobot e Oxidized, verificação no worker, painel de saúde e alertas por falha
  consecutiva — **Incremento 1B**, que não começa antes de 1A.1 e 1A.2 convergirem.
- Cadastro de dispositivos, vínculo de credencial a dispositivo, validação de conectividade e
  descoberta — Incremento 2.
- Semântica, serviço de avaliação e pontos de aplicação da lista de destinos autorizados — Incremento
  2. Aqui existe apenas o ponto de extensão de FR-040.
- Declaração de escopo assinada por token de curta validade, armazenamento compartilhado de
  identificadores de job e idempotência — Incremento 2, quando houver operação real a proteger.
- Sincronização, importação de inventário, leitura de configurações e backup — Incremento 3.
- Reconciliação com inventário canônico externo — Incremento 3.
- Provedor de identidade corporativo, autenticação federada e segundo fator.
- Perfis personalizados, permissões por objeto e delegação temporária.
- Operação e infraestrutura do cofre em si, pré-requisito de ambiente.
- Hierarquia de unidades operacionais e herança de permissão.

## Assumptions

- Existe um cofre de segredos no ambiente de implantação; a plataforma o consome por referência.
- O primeiro Administrador de cada organização é provisionado na implantação, junto com o primeiro
  ambiente.
- O descarte de auditoria é operado por quem administra a instalação, com credencial distinta da
  aplicação.
- A autoridade certificadora interna é emitida e rotacionada pelo procedimento de implantação.
- A lista de proxies confiáveis é definida na implantação, não pela aplicação.
- As metas de disponibilidade e a janela operacional acordada entram com o 1A.2.
- A carga prevista para o piloto, base de FR-048 e SC-020, é a de uma instalação com até 10
  organizações e uso administrativo — não operacional — de uma equipe pequena.
- Confirmado com o cliente do piloto: a primeira demonstração de **valor operacional para o NOC**
  ocorre no 1B. O 1A.1 é entrega de segurança e administração, não demonstração comercial.
- A interface é apresentada em português do Brasil.
