# Feature Specification: Cadastro e Validação de Dispositivos

**Feature Branch**: `002-cadastro-validacao-dispositivos`

**Created**: 2026-08-26

**Status**: Aprovada — 2026-08-31

**Revisão**: 2026-08-31 — elevada de Draft após convergência do Incremento 1 (1A.1 + 1A.2 + 1B) e
aprovação do plano de implementação. Incorpora decisões de produto: catálogo global versionado;
credenciais compartilhadas; invalidação de veredito; recuperação de validação órfã; rate limit por
dispositivo; distinção UX de estados; métrica SC-002; allowlist em três camadas (ADR-0020); Redis
(ADR-0006 ativada); faseamento de fabricantes (Fase A Cisco/FortiOS, Fase B Junos/RouterOS); SC-004 como
gate de piloto, não de merge.

**Revisão anterior**: 2026-08-26 — recebe do Incremento 1 o que lá não tinha consumidor: semântica e
serviço de destinos autorizados, declaração de escopo assinada, idempotência e armazenamento de
identificadores de job (ADR-0005 rev.2, ADR-0006).

**Input**: User description: "Incremento 2 — Cadastro e validação de dispositivos: cadastro pendente local; seleção de credenciais existentes; SSH com senha, SSH com chave e token de API HTTPS; validação de conectividade e descoberta inicial; versionamento de credencial e invalidação de vereditos; reconciliação futura com Nautobot; laboratório ou piloto com equipamento real fornecido pela Renove antes da validação SC-010."

## Dependência do Incremento 1

Este incremento **não é implementável isoladamente**. Ele consome, sem reconstruir, o que **1A.1 +
1A.2 + 1B** entregam: organização e ambiente como fronteira de isolamento, perfis e negação por
padrão, trilha de auditoria imutável com ingestão de eventos do worker, ciclo de vida de credenciais
em cofre, canal mTLS com claim assinada, exceção de resolução de segredo para conectores (ADR-0016),
política de egress do host (ADR-0018), agendador por lease, e o **ponto de extensão** da lista de
destinos autorizados (FR-040 do 1A.1).

O que ele **constrói** e o Incremento 1 deliberadamente não construiu, por não ter consumidor lá:
a semântica e o serviço de avaliação dos destinos autorizados, a declaração de escopo assinada de
curta validade, a idempotência por identificador de job e o armazenamento compartilhado que a
sustenta.

**Pré-requisito cumprido**: Incremento 1 convergiu em 2026-08-31. Artefatos de planejamento deste
incremento: `plan.md`, `data-model.md`, `research.md`, `tasks.md`, `contracts/`, ADRs 0019–0021.

**Insumos existentes**: as decisões preliminares R8 (classificação de falhas multivendor), R9 (redação
de segredos na saída do equipamento) e R11 (estratégia de descoberta), além da versão do contrato
`probe-v1.yaml` que continha `/v1/validations`, estão preservadas no commit `4f772e5`. Servem de ponto
de partida do plano futuro, e não valem como decisão fechada.

## De-para com a especificação unificada

| Aqui | Era | | Aqui | Era |
|---|---|---|---|---|
| FR-001 a FR-007 | FR-024 a FR-030 | | FR-016 | FR-036 |
| FR-008 | FR-019 | | FR-017 | FR-037 |
| FR-009 | FR-046 | | FR-018 | **novo** (aplicação da allowlist) |
| FR-024 a FR-028 | Inc 1 rev.1 FR-023 a FR-026 | destinos autorizados, movidos |
| FR-029 a FR-032 | Inc 1 rev.1 FR-028, FR-030 | escopo assinado e idempotência, movidos |
| FR-010 | FR-018 (o uso, não o catálogo) | | FR-019 a FR-023 | FR-038 a FR-042 |
| FR-011 a FR-015 | FR-031 a FR-035 | | SR-001 | SR-006 |

Permaneceram no Incremento 1: FR-001 a FR-017, FR-020 a FR-023, FR-043 a FR-045; SR-001 a SR-005 e
SR-007 a SR-013 da numeração antiga.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Cadastrar dispositivo multivendor (Priority: P1)

O Analista de NOC coloca um equipamento sob gestão. Informa o nome, escolhe fornecedor, tipo e
plataforma a partir de um catálogo controlado, informa o endereço de gerenciamento e o site, e
seleciona uma credencial já provisionada — identificando-a apenas pelo apelido. O dispositivo nasce
como registro de origem manual, pendente de reconciliação com o inventário canônico, com a
conectividade ainda não comprovada.

**Why this priority**: é o objetivo declarado do incremento e a primeira fatia que o operador usa no
dia a dia. Substitui a planilha de inventário por um registro estruturado, isolado por ambiente.

**Independent Test**: cadastrar um dispositivo e confirmar que ele aparece na listagem do próprio
ambiente com estado "não validado", que nenhum valor de credencial é exibido, que endereço duplicado no
mesmo ambiente é recusado e que endereço fora dos destinos autorizados é bloqueado.

**Acceptance Scenarios**:

1. **Given** um Analista de NOC em ambiente com credenciais provisionadas e destinos configurados,
   **When** informa nome, fornecedor, tipo, plataforma, endereço, porta e site válidos e seleciona uma
   credencial pelo apelido, **Then** o dispositivo é criado com origem "cadastro manual", estado de
   inventário "pendente de reconciliação" e estado de validação "não validado".
2. **Given** um endereço já cadastrado no ambiente, **When** o operador tenta cadastrá-lo de novo,
   **Then** é recusado com mensagem que identifica o registro existente. O mesmo endereço em outro
   ambiente é permitido.
3. **Given** um endereço não coberto pelos destinos autorizados do ambiente, **When** o operador tenta
   cadastrá-lo, **Then** é recusado indicando que o alvo está fora do escopo autorizado, e a tentativa é
   registrada.
4. **Given** um ambiente sem credencial elegível para a plataforma escolhida, **When** o operador
   conclui o cadastro, **Then** o dispositivo é salvo em "sem credencial" e a plataforma oferece
   encaminhar solicitação de provisionamento.
5. **Given** uma credencial de outro ambiente, **When** o operador tenta vinculá-la, **Then** é
   recusado, mesmo dentro da mesma organização.

---

### User Story 2 - Validar conectividade sem revelar credenciais (Priority: P2)

Com o dispositivo cadastrado, o operador precisa comprovar que a plataforma o alcança e autentica nele
antes de confiar em qualquer dado. Dispara uma validação sob demanda e recebe um veredito objetivo.
Quando falha, a mensagem diz o que fazer a seguir sem expor nada sobre o segredo utilizado.

**Why this priority**: um cadastro sem conectividade comprovada é uma planilha com outro nome. É também
o ponto de maior risco de vazamento de credencial e de impacto na rede do cliente.

**Independent Test**: disparar validações contra alvos preparados — alcançável e autenticável,
inalcançável, credencial incorreta, método incompatível, certificado inválido e destino fora da lista —
conferindo que cada um retorna a categoria correta, que todas as tentativas são auditadas e que nenhuma
resposta contém fragmento, tamanho ou eco do segredo.

**Acceptance Scenarios**:

1. **Given** um dispositivo com credencial válida e alcançável, **When** a validação é disparada,
   **Then** o resultado é sucesso, o estado passa a validado, a data é exibida e a trilha registra
   autor, alvo, método, versão da credencial, veredito e duração.
2. **Given** um endereço que não responde, **When** validado, **Then** o resultado é inalcançável, com
   orientação sobre rota, filtro e disponibilidade.
3. **Given** credencial incorreta ou revogada, **When** validado, **Then** o resultado é falha de
   autenticação, com mensagem idêntica para identificador inexistente e segredo incorreto.
4. **Given** um equipamento cujo certificado está expirado, inválido ou não é confiável, **When**
   validado por método sobre canal cifrado, **Then** o resultado é erro de TLS ou certificado, com
   mensagem que aponta o certificado — **nunca** apresentado como equipamento inalcançável.
5. **Given** uma plataforma de linha de comando com credencial de token de acesso, **When** validado,
   **Then** o resultado é método incompatível, indicando os métodos elegíveis.
6. **Given** um equipamento que autentica mas cujo acesso não permite os comandos de leitura,
   **When** validado, **Then** o resultado é autorização insuficiente, distinto de falha de
   autenticação.
7. **Given** um nome de domínio autorizado que passou a resolver para endereço fora da lista, **When**
   validado, **Then** a conexão não é estabelecida e o resultado é alvo fora da faixa autorizada.
8. **Given** o limite de tentativas atingido, **When** o operador dispara nova validação, **Then** é
   recusada, com indicação de quando repetir e explicação de que o limite evita bloquear a conta no
   equipamento.
9. **Given** qualquer resultado, **When** consultado em detalhe, resposta, registro ou exportação,
   **Then** nenhum contém valor, fragmento, comprimento, resumo criptográfico ou eco da credencial.

---

### User Story 3 - Descoberta inicial e tratamento de divergências (Priority: P3)

Após uma validação bem-sucedida, a plataforma coleta a identificação básica do equipamento e mostra ao
operador o que foi declarado no cadastro lado a lado com o que o próprio equipamento reportou. Onde
houver diferença, o operador decide.

**Why this priority**: fecha o ciclo e revela erros de cadastro logo no início. Depende da validação
bem-sucedida, por isso é a última fatia.

**Independent Test**: validar um dispositivo cujo fornecedor declarado difere do real e confirmar que a
divergência é destacada, que o valor declarado permanece inalterado até confirmação explícita e que a
adoção gera registro de auditoria com valor anterior e novo.

**Acceptance Scenarios**:

1. **Given** uma validação bem-sucedida em equipamento suportado, **When** o operador abre o resultado,
   **Then** vê hostname reportado, fabricante, modelo, versão de sistema operacional, número de série,
   tempo de atividade e quantidade de interfaces, com data da coleta.
2. **Given** fornecedor descoberto diferente do declarado, **When** o operador abre o resultado,
   **Then** a divergência é destacada com rótulo textual, o declarado permanece inalterado e é oferecida
   a ação explícita de adotar o descoberto.
3. **Given** uma divergência, **When** o operador confirma a adoção, **Then** o cadastro é atualizado e
   a trilha registra valor anterior, valor novo, autor e horário.
4. **Given** combinação de fornecedor e versão sem suporte de coleta, **When** a validação termina,
   **Then** o veredito de conectividade permanece sucesso, a limitação é informada em texto e os campos
   aparecem como indisponíveis, nunca vazios ou zerados.
5. **Given** saída bruta contendo segredo em texto claro, **When** apresentada ou armazenada, **Then**
   o segredo aparece mascarado e o acesso à saída bruta é restrito aos perfis autorizados.
6. **Given** um dispositivo já validado, **When** a credencial vinculada é rotacionada, **Then** ele
   deixa de ser apresentado como validado e passa a "validação necessária", ainda que nada tenha mudado
   no equipamento nem no vínculo.

---

### Edge Cases

- Credencial revogada ou removida entre o cadastro e a validação: vínculo sinalizado como inválido e
  validação retorna falha de autenticação.
- Rotação em credencial compartilhada por vários dispositivos: todos os vereditos da versão anterior são
  invalidados de uma vez, e o operador vê quantos e quais.
- Versão de credencial pedida já inexistente no cofre: veredito próprio, sem cair silenciosamente para
  a versão corrente.
- Identidade do host alterada desde a última validação bem-sucedida: veredito de identidade não
  confiável, exigindo confirmação explícita — distinto de erro de certificado e de inalcançável.
- Equipamento atrás de tradução de endereços respondendo hostname diferente: divergência de hostname,
  não falha.
- Duas validações simultâneas no mesmo dispositivo: apenas uma executa; a segunda recebe o resultado em
  andamento, sem abrir nova sessão no equipamento.
- Dispositivo editado ou arquivado durante validação em andamento: a validação conclui e é registrada,
  com o resultado marcado como referente à versão anterior do cadastro.
- Limite de sessões concorrentes esgotado no equipamento: veredito de protocolo indisponível, distinto
  de inalcançável.
- Tempo limite excedido após o login ter ocorrido: veredito de tempo limite, com aviso de possível
  sessão remanescente.
- Validação interrompida por queda do serviço, deixando o estado `validating` órfão: após **2× o tempo
  limite** configurado da validação, recuperado para o estado anterior (`not_validated` ou
  `validation_required`), e a tentativa registrada como `interrupted` — sem nova sessão no equipamento.
- Descoberta que falha parcialmente após conectividade bem-sucedida: distinguível de suporte parcial da
  plataforma.
- Resultado mais antigo que o limite de frescor configurado: exibido como obsoleto, e o dispositivo não
  é apresentado como validado.
- Lista de destinos alterada durante validação em andamento, deixando o alvo descoberto: a validação em
  curso conclui, e as seguintes são bloqueadas.

## Requirements *(mandatory)*

### Functional Requirements

#### Cadastro do dispositivo

- **FR-001**: Sistema MUST permitir cadastrar um dispositivo informando nome, fornecedor, tipo,
  plataforma, endereço de gerenciamento, porta, site, unidade operacional quando aplicável e etiquetas
  opcionais. O dispositivo MUST pertencer ao ambiente ativo da sessão.
- **FR-002**: Sistema MUST oferecer fornecedor, tipo e plataforma a partir de um **catálogo global
  versionado** à instalação (sem revelar uso entre organizações na interface), e a combinação de
  fornecedor e plataforma MUST determinar quais métodos de autenticação são elegíveis. O catálogo MUST
  declarar suporte aos quatro fabricantes prioritários desde o início; a **implementação e validação
  real** seguem faseamento aprovado — Fase A: Cisco IOS-XE e FortiOS; Fase B: Juniper Junos e MikroTik
  RouterOS (ver `research.md` D1).
- **FR-003**: Sistema MUST validar o formato do endereço e MUST recusar endereço já cadastrado no mesmo
  ambiente, identificando o registro existente. O mesmo endereço em ambientes distintos MUST ser
  permitido.
- **FR-004**: Sistema MUST criar todo dispositivo com origem "cadastro manual", estado de inventário
  "pendente de reconciliação" e estado de validação "não validado".
- **FR-005**: Sistema MUST NOT tratar o dispositivo cadastrado como inventário canônico e MUST NOT
  gravá-lo em nenhum sistema externo neste incremento.
- **FR-006**: Usuários autorizados MUST ser capazes de editar os atributos declarados e de arquivar um
  dispositivo; Sistema MUST NOT permitir exclusão definitiva.
- **FR-007**: Usuários MUST ser capazes de listar e buscar dispositivos por nome, endereço, fornecedor,
  site, unidade operacional, etiqueta e estado, restritos à organização e ao ambiente ativos.

#### Vínculo com credencial e versionamento

- **FR-008**: Usuários autorizados MUST ser capazes de vincular ao dispositivo uma credencial existente
  **do mesmo ambiente**, e Sistema MUST invalidar o último veredito sempre que o vínculo for criado,
  trocado ou desfeito.
- **FR-009**: Todo veredito MUST registrar a versão da credencial com que foi obtido e MUST ser válido
  apenas para aquela versão. Sistema MUST apresentar como **`validation_required`**, e não como
  **`validated`**, todo dispositivo cuja credencial esteja em versão diferente da registrada no último
  veredito. **Rotação, revogação, troca ou desvínculo** de credencial MUST invalidar o último veredito
  — **inclusive vereditos de falha** — e devolver os dispositivos vinculados a `validation_required`.
  Múltiplos dispositivos MAY compartilhar a mesma credencial; antes de confirmar rotação, Sistema MUST
  exibir a **contagem e lista** dos dispositivos afetados.
- **FR-010**: Sistema MUST conectar ao equipamento pelos métodos usuário e segredo por linha de comando
  remota, chave privada por linha de comando remota e token de acesso por interface de programação sobre
  canal cifrado, resolvendo a referência de credencial na versão exata pedida e recusando quando essa
  versão não existir mais.

#### Validação de conectividade

- **FR-011**: Usuários autorizados MUST ser capazes de disparar a validação sob demanda; ela MUST ser
  estritamente de leitura e MUST NOT alterar qualquer configuração do equipamento.
- **FR-012**: Sistema MUST verificar, em ordem, cobertura do destino pela lista autorizada,
  alcançabilidade de rede, disponibilidade do protocolo, validade do canal cifrado quando aplicável,
  autenticação e autorização mínima para leitura, interrompendo na primeira etapa que falhar.
- **FR-013**: Sistema MUST classificar o desfecho em uma destas categorias distintas: sucesso, alvo fora
  da faixa autorizada, inalcançável, protocolo indisponível, **erro de TLS ou certificado do
  equipamento**, falha de autenticação, autorização insuficiente, tempo limite excedido, identidade do
  equipamento não confiável, método incompatível com a plataforma, versão de credencial indisponível.
  Erro de TLS ou certificado MUST NOT ser apresentado como inalcançável.
- **FR-014**: Mensagens de falha MUST ser acionáveis e MUST NOT revelar valor, fragmento, comprimento,
  resumo criptográfico ou eco da credencial, e MUST NOT distinguir identificador inexistente de segredo
  incorreto.
- **FR-015**: Sistema MUST registrar cada tentativa com autor, horário, dispositivo alvo, método, versão
  da credencial, veredito, categoria e duração, sem qualquer parâmetro sensível.
- **FR-016**: Sistema MUST aplicar limite de tentativas com espera progressiva **por dispositivo**
  (padrão: 5 tentativas, backoff 1/2/4/8 minutos, teto 15 min — mesma curva do login FR-005), com
  contador independente por dispositivo. Sistema MUST informar quando o limite foi atingido e quando
  será possível repetir.
- **FR-017**: Sistema MUST exibir a data da última validação bem-sucedida e MUST sinalizar o resultado
  como obsoleto quando exceder o limite de frescor configurado.
- **FR-018**: Sistema MUST aplicar a allowlist em **três camadas** (ADR-0020): (1) firewall do host —
  CIDR/porta estática; (2) `authorized_destination` por par organização+ambiente — no cadastro sobre o
  endereço declarado; (3) na conexão, sobre o endereço efetivamente resolvido, fixando o conjunto
  aprovado antes de conectar, sem nova resolução de nome. Em conflito ou empate irresolvível: negar por
  padrão.

#### Destinos autorizados por ambiente

- **FR-024**: Administrador da Plataforma MUST ser capaz de manter, por ambiente de cada organização,
  uma lista de destinos autorizados composta por endereços individuais, faixas em notação de prefixo e
  nomes de domínio, incluindo curinga. A lista de um ambiente MUST NOT ter efeito sobre outro. Lista
  vazia MUST significar nenhum destino autorizado.
- **FR-025**: Sistema MUST avaliar um destino de forma determinística, cobrindo: endereço coberto e não
  coberto; faixas e sobreposições; nomes de domínio resolvidos para um ou vários endereços, sendo não
  coberto quando **qualquer** endereço resolvido estiver fora da lista; falha de resolução como
  resultado **indeterminado**, distinto de não coberto; endereços IPv4 e IPv6.
- **FR-026**: Quando mais de uma entrada casar com o mesmo destino, Sistema MUST aplicar esta regra de
  desempate, nesta ordem: **a entrada mais específica vence** — maior prefixo de faixa; para nome de
  domínio, correspondência exata vence curinga. Persistindo o empate, Sistema MUST **negar por padrão**
  e MUST registrar um conflito de política, para que a ambiguidade seja corrigida em vez de resolvida
  arbitrariamente.
- **FR-027**: Sistema MUST auditar toda alteração da lista com conteúdo anterior e novo, e MUST
  sinalizar a mudança de cobertura resultante sem remover nenhum registro. Dispositivos que deixem de
  estar cobertos MUST ter a validação bloqueada, sem serem excluídos nem arquivados.
- **FR-028**: Sistema MUST expor a avaliação como serviço consultável por perfis autorizados,
  respondendo cobertura, entrada que cobriu, endereços resolvidos e conflito de política quando houver,
  com limite de requisições próprio por resolver nomes a pedido do usuário.

#### Escopo assinado e idempotência na fronteira interna

- **FR-029**: O escopo de uma requisição ao worker — organização, ambiente, operador, permissões,
  dispositivo alvo, identificador único do job e prazo de validade — MUST viajar como declaração
  assinada pela camada de aplicação, e MUST NOT ser aceito como dado livre no corpo. Isto substitui, no
  Incremento 2, a confiança na identidade de serviço que bastava no Incremento 1, porque aqui o worker
  passa a executar operações contra equipamento de terceiros.
- **FR-030**: O worker MUST revalidar a declaração antes de qualquer execução, recusando quando a
  assinatura não confere, o prazo expirou, o dispositivo alvo diverge do declarado ou as permissões não
  contemplam a ação. Toda recusa MUST ser registrada pelo endpoint de ingestão de auditoria do
  Incremento 1, com o escopo determinado por aquele mesmo critério de verificação.
- **FR-031**: Sistema MUST manter os identificadores de job já consumidos em armazenamento
  compartilhado entre réplicas do worker, com prazo de vida igual ou superior à validade da declaração.
  Reapresentar um identificador consumido MUST devolver o resultado anterior sem nova execução.
- **FR-032**: Quando o armazenamento de identificadores estiver indisponível, o worker MUST **recusar**
  os jobs em vez de executá-los sem garantia de idempotência. A tolerância de relógio entre aplicação e
  worker MUST ser declarada com valor e verificada em teste.

#### Descoberta inicial

- **FR-019**: Após validação bem-sucedida, Sistema MUST coletar, somente por leitura, hostname
  reportado, fabricante, modelo, versão do sistema operacional, número de série, tempo de atividade e
  quantidade de interfaces.
- **FR-020**: Sistema MUST apresentar o resultado lado a lado com os valores declarados, destacando cada
  divergência com rótulo textual e não apenas por cor.
- **FR-021**: Sistema MUST NOT sobrescrever automaticamente valores declarados; a adoção MUST exigir
  confirmação explícita e MUST ser registrada com valor anterior e novo.
- **FR-022**: Quando a coleta não for suportada para a combinação de fornecedor e versão, Sistema MUST
  informar a limitação em texto, MUST exibir os campos como indisponíveis e MUST preservar o veredito de
  conectividade como válido.
- **FR-023**: Sistema MUST mascarar segredos presentes na saída bruta antes de exibir, armazenar ou
  exportar, e MUST aplicar retenção limitada e acesso restrito a essa saída.

### Requisitos de Segurança

- **SR-001**: A validação MUST ser executada com o menor privilégio suficiente para comprovar acesso de
  leitura, sem solicitar nem exercer privilégio administrativo no equipamento.
- **SR-002**: Nenhum valor de credencial MUST aparecer em veredito, resultado de descoberta, saída
  bruta, mensagem de erro ou exportação, em nenhuma circunstância e para nenhum perfil.
- **SR-003**: Falha de TLS ou certificado do equipamento MUST ser classificada como estado próprio, com
  mensagem que identifica o certificado e a ação corretiva, e MUST NOT ser apresentada como
  indisponibilidade ou inalcançabilidade.
- **SR-004**: Saída bruta e resultados de descoberta MUST ter retenção configurável, descarte efetivo e
  acesso mais restrito que o da descoberta normalizada.
- **SR-005**: Cada ambiente MUST possuir uma lista de destinos autorizados que restringe quais destinos
  podem ser cadastrados e alcançados. A verificação MUST ocorrer no cadastro e novamente no momento da
  conexão, sobre o endereço efetivamente resolvido. Empate irresolvível na avaliação MUST negar por
  padrão.
- **SR-006**: O worker MUST NOT confiar em organização, ambiente, operador, permissão ou dispositivo
  recebidos como dados livres: esses valores MUST chegar como declaração assinada de curta validade e
  MUST ser revalidados antes de qualquer execução.
- **SR-007**: Sistema MUST impedir reexecução por reapresentação de uma declaração já consumida. Na
  indisponibilidade desse controle, Sistema MUST falhar fechado — recusar — e nunca executar sem a
  garantia.
- **SR-008**: Todos os requisitos de segurança do Incremento 1 permanecem em vigor e MUST ser
  respeitados por todo fluxo deste incremento — em especial o isolamento por organização e ambiente, a
  auditoria imutável e a falha fechada quando a trilha estiver indisponível.

### Key Entities

- **Dispositivo**: equipamento de rede sob gestão, com atributos declarados, origem, estado de
  inventário, estado de validação, versão de credencial do último veredito e vínculo opcional com uma
  credencial do mesmo ambiente.
- **Catálogo de Fornecedor e Plataforma**: conjunto controlado de fornecedores, tipos e plataformas
  suportados, que determina métodos elegíveis e cobertura da descoberta.
- **Tentativa de Validação**: registro de uma verificação, com autor, horário, alvo, método, versão da
  credencial, endereço resolvido, veredito, categoria, etapa da falha e duração.
- **Resultado de Descoberta**: identificação reportada pelo equipamento, com data da coleta e indicação
  explícita de campos não suportados.
- **Divergência**: diferença entre valor declarado e descoberto, com estado pendente ou resolvida e o
  registro de quem a resolveu.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um operador conclui o cadastro de um dispositivo e obtém o veredito de validação em até 3
  minutos, sem consultar documentação externa.
- **SC-002**: Ao menos **95%** das falhas de validação, medidas sobre **todas as tentativas concluídas
  com veredito de falha em janela contínua de 30 dias por ambiente**, são apresentadas em uma das onze
  categorias acionáveis de FR-013 — e não como erro genérico ou desconhecido. O denominador exclui
  tentativas interrompidas (`interrupted`) e recusas de rate limit antes da execução.
- **SC-003**: 95% das validações retornam veredito em até 30 segundos, e as demais encerram com a
  categoria de tempo limite em vez de permanecerem pendentes.
- **SC-004**: Para os quatro fornecedores prioritários, a descoberta inicial retorna fabricante, modelo
  e versão de sistema operacional em ao menos 90% dos dispositivos alcançáveis e autenticáveis, medido
  no laboratório descrito em Pré-requisitos de Entrega. Alvos simulados MUST NOT ser usados para
  comprovar este critério. **SC-004 é gate de piloto/laboratório Renove — não bloqueia merge.** CI e
  desenvolvimento usam simuladores; equipamento real comprova SC-004 no piloto.
- **SC-005**: 100% das tentativas de cadastrar ou conectar a destino fora da lista autorizada são
  bloqueadas e registradas, incluindo o caso em que um nome de domínio autorizado resolve para endereço
  não autorizado.
- **SC-006**: 100% das falhas de TLS ou certificado do equipamento são apresentadas como erro de
  certificado; nenhuma é apresentada como equipamento inalcançável.
- **SC-007**: Ao menos 90% dos operadores concluem o primeiro cadastro sem apoio e sem erro de
  preenchimento, em teste de aceitação com usuários reais.

## Pré-requisitos de Entrega

Condições externas ao código, que precisam estar satisfeitas antes das fases correspondentes:

1. **Incremento 1 concluído e convergido** — cumprido em 2026-08-31.
2. **Laboratório de validação provido pela Renove**, disponível **antes do início do piloto**, contendo
   equipamentos reais ou imagens oficiais homologadas dos quatro fornecedores prioritários. É a única
   base aceitável para medir SC-004. A responsabilidade de provisionamento é da Renove, e o prazo é
   dependência de cronograma, não item de backlog técnico.
3. **Matriz de fabricantes e versões do piloto fechada**, conforme dependência já registrada no PRD.

## Limites de Escopo

Fora deste incremento:

- Reconciliação, promoção ou sincronização do cadastro com inventário canônico externo. Este incremento
  **prepara** o caminho — origem do registro, estado "pendente de reconciliação", nenhuma gravação
  externa — e a reconciliação com o Nautobot fica para o Incremento 3.
- Cadastro em lote, importação de planilha e descoberta automática por varredura de rede.
- Backup de configuração, comparação de versões e classificação de mudança.
- Qualquer ação de escrita em equipamento, catálogo de automações, aprovação e execução.
- Validação pré-mudança, centro de incidentes, correlação e assistente de inteligência artificial.
- Métodos de acesso além dos três de FR-010.
- Hierarquia de unidades operacionais e herança de permissão entre elas.
- Topologia, detalhamento de interfaces e gestão de espaço de endereços.
- Agendamento e revalidação automática de conectividade — **confirmado fora deste incremento**
  (decisão de produto 2026-08-31).
- Destino após login bem-sucedido (B-005) — permanece no backlog; fora deste incremento.
- Movimentação de dispositivos entre ambientes após o cadastro.

## Assumptions

- O Incremento 1 (1A.1 + 1A.2 + 1B) entregou organização, ambiente, perfis, auditoria com ingestão de
  eventos do worker, cofre, saúde de conectores, claim assinada, egress do host e exceção de segredo
  para conectores. Este incremento consome sem reconstruir, e acrescenta allowlist por tenant, validação
  multivendor, descoberta somente-leitura, Redis para `jti`/lock, e segunda exceção de segredo para
  dispositivos (ADR-0019).
- A conectividade de rede entre a plataforma e a faixa de gerenciamento já foi autorizada e segmentada
  pelo cliente; a lista de destinos autorizados é o controle da plataforma, não substitui os controles
  de rede.
- Os fornecedores prioritários são Cisco IOS e IOS-XE, Fortinet FortiOS, MikroTik RouterOS e Juniper
  Junos.
- O volume alvo é de até 300 dispositivos por organização no piloto, distribuídos entre seus ambientes.
- A validação é sempre disparada por ação humana neste incremento.
