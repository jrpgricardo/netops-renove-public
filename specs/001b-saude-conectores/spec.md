# Feature Specification: Saúde de Conectores e Valor Operacional (1B)

**Feature Branch**: `001b-saude-conectores`

**Created**: 2026-08-26

**Status**: Draft — **bloqueado até a convergência do 1A**

**Input**: Incremento 1B — Saúde de conectores e valor operacional: conectores somente leitura de Nautobot e Oxidized; verificação de conectividade no worker; painel de saúde; estado, última verificação e erro sanitizado; alertas após três falhas; métricas e testes de conectores.

## Dependência do 1A

Este incremento **não é implementável isoladamente**. Ele consome, sem reconstruir, tudo que a
[Fundação Mínima Segura](../001a-fundacao-minima-segura/spec.md) entrega: organização e ambiente como
fronteira de isolamento, perfis e negação por padrão, trilha imutável com ingestão de eventos do
worker, ciclo de vida de credenciais em cofre, e o canal mTLS entre aplicação e worker.

Por decisão registrada, **nenhuma tarefa deste incremento é gerada antes da convergência do 1A**.

Juntos, 1A e 1B cobrem a **Fase 1 do PRD**: 1A entrega a fundação, 1B entrega a visibilidade dos
conectores. É aqui que o operador vê valor pela primeira vez — a resposta para "a plataforma está
conseguindo falar com os meus sistemas?".

## Convenção de numeração

Identificadores são únicos entre 1A e 1B, porque os dois são metades da mesma fase e se referenciam.
FR-027 a FR-031 **mantêm os números que tinham** na spec unificada do Incremento 1 (commit `2e23e56`);
o que é novo recebe o próximo número livre da sequência global.

| Faixa | Origem |
|---|---|
| FR-027 a FR-031 | Incremento 1 unificado, mesmos números |
| FR-044 a FR-046 | novos — painel, alertas e métricas de conector |
| SR-015 a SR-017 | novos — resolução de segredo, sanitização e superfície somente-leitura |
| SC-013 a SC-018 | novos |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registrar conectores e verificar saúde (Priority: P1)

O Administrador registra, por ambiente, o endereço dos conectores Nautobot e Oxidized do cliente e a
credencial que os acessa. O operador então dispara a verificação e vê se cada um está alcançável,
quando foi a última verificação e — quando falha — um erro sanitizado que diz o que fazer, sem revelar
credencial nem detalhe interno do ambiente.

**Why this priority**: é o valor que o PRD pede na Fase 1 e o primeiro que o cliente enxerga.

**Independent Test**: registrar um conector alcançável, um inalcançável, um com credencial inválida e
um com certificado expirado; confirmar quatro estados distintos, nenhuma resposta com segredo, e um
evento de auditoria por verificação.

**Acceptance Scenarios**:

1. **Given** um Administrador, **When** registra um conector com tipo, endereço e credencial
   referenciada do mesmo ambiente, **Then** ele é salvo no ambiente ativo e a operação é auditada.
2. **Given** um conector alcançável e autenticável, **When** o operador dispara a verificação,
   **Then** o estado é disponível, com data e hora.
3. **Given** um conector inalcançável, **When** verificado, **Then** o estado é indisponível, com erro
   sanitizado orientando sobre rota, filtro e disponibilidade do serviço.
4. **Given** um conector com credencial inválida, **When** verificado, **Then** o estado distingue
   falha de autenticação de indisponibilidade.
5. **Given** um conector cujo certificado está expirado ou não é confiável, **When** verificado,
   **Then** o estado é erro de TLS ou certificado — **nunca** apresentado como indisponibilidade.
6. **Given** uma verificação que excede 5 segundos, **When** ela ocorre, **Then** encerra em tempo
   limite classificado, e não permanece pendente.
7. **Given** qualquer resultado, **When** exibido, registrado ou exportado, **Then** não contém
   credencial, token, cabeçalho de autenticação, corpo bruto da resposta nem caminho interno.
8. **Given** a camada de aplicação, **When** qualquer verificação roda, **Then** o valor da credencial
   nunca sai do worker: a aplicação recebe apenas estado, momento e erro sanitizado.
9. **Given** a plataforma neste incremento, **When** o operador procura importar inventário,
   sincronizar ou disparar backup, **Then** nenhuma dessas ações existe.

---

### User Story 2 - Painel de saúde e alertas (Priority: P2)

O operador abre um painel único com a saúde de tudo: cofre, worker, banco, trilha e cada conector
registrado. Falhas repetidas de um mesmo conector geram alerta, sem que uma oscilação isolada vire
ruído.

**Why this priority**: transforma verificação pontual em acompanhamento. Depende da US1.

**Independent Test**: provocar duas falhas seguidas em um conector e confirmar que não há alerta;
provocar a terceira e confirmar que há; restabelecer e confirmar que o contador zera.

**Acceptance Scenarios**:

1. **Given** conectores registrados e os componentes internos do 1A, **When** o operador abre o painel,
   **Then** vê estado, última verificação e ação sugerida de cada um, com rótulo textual além da cor.
2. **Given** um conector que falha duas vezes seguidas, **When** a segunda falha ocorre, **Then**
   nenhum alerta é emitido.
3. **Given** o mesmo conector, **When** a terceira falha consecutiva ocorre, **Then** o alerta é
   emitido, identificando o conector, o estado e a ação corretiva.
4. **Given** um conector em alerta, **When** uma verificação bem-sucedida ocorre, **Then** o contador
   de falhas consecutivas zera e o alerta é encerrado.
5. **Given** a trilha de auditoria indisponível, **When** isso ocorre, **Then** o alerta é imediato e
   **não** espera três falhas — a regra de três falhas vale para conectores, não para o que bloqueia
   operação crítica (FR-043 do 1A).

---

### Edge Cases

- Conector registrado com credencial de outro ambiente: recusado.
- Endereço com credencial embutida na URL: recusado na gravação, com o motivo.
- Conector removido durante verificação em andamento: a verificação conclui e é registrada como
  referente ao registro anterior.
- Conector que responde com corpo inesperado: estado de resposta inválida, distinto de indisponível e
  de falha de autenticação.
- Conector que responde corretamente mas em versão incompatível do serviço: estado de resposta
  inválida, com a versão observada no erro sanitizado.
- Credencial do conector revogada entre o registro e a verificação: falha de autenticação, e o
  conector é sinalizado como sem credencial válida.
- Tempo limite durante o handshake TLS: prevalece erro de TLS sobre tempo limite, porque a causa
  acionável é o certificado.
- Alerta ativo quando o conector é arquivado: o alerta é encerrado junto, com o motivo registrado.
- Worker indisponível quando a verificação é disparada: estado próprio, distinto de conector
  indisponível — o problema é da plataforma, não do cliente.

## Requirements *(mandatory)*

### Functional Requirements

#### Conectores

- **FR-027**: Administrador MUST ser capaz de registrar, por ambiente, conectores dos tipos Nautobot e
  Oxidized, informando endereço de serviço e credencial referenciada do mesmo ambiente. Sistema MUST
  recusar endereço que contenha credencial ou parâmetro de autenticação embutido.
- **FR-028**: Usuários autorizados MUST ser capazes de disparar uma verificação de saúde **somente de
  leitura**, que confirma alcançabilidade, validade do canal cifrado e autenticação, apresentando
  estado, data e hora da última verificação e, em falha, erro sanitizado. A verificação MUST ser
  **executada pelo worker**, que recebe o valor da credencial pelo canal mTLS interno, o mantém apenas
  em memória durante a conexão e o descarta imediatamente.

  A **resolução** do valor MUST ocorrer na aplicação, por um caminho único e nomeado
  (`apps/web/lib/connectors/secret-bridge.ts`), e somente depois de validar, nesta ordem: RBAC,
  organização, ambiente, conector, credencial e allowlist de destino. Ver **ADR-0016**.

  > **Correção de 2026-08-30.** Até esta data o texto dizia que o worker era o "único componente
  > autorizado a resolver o valor de uma credencial". Isso descrevia uma arquitetura que nunca foi
  > construída: pela revisão da ADR-0010, o worker **não alcança o cofre** — sem token, sem endereço,
  > sem cliente, sem rota de rede —, e três testes de ausência mais uma regra de firewall provam isso.
  > O responsável pelo produto decidiu manter essa garantia intacta e abrir uma exceção estreita na
  > aplicação (ADR-0016, emenda ao Princípio I da Constitution). A spec tem precedência acima da ADR,
  > então deixar o texto antigo faria o documento que governa contradizer o que foi aprovado — e a
  > contradição pesaria contra a implementação, não a favor dela.
- **FR-029**: Sistema MUST classificar o resultado em estados distintos: disponível, indisponível, erro
  de TLS ou certificado, falha de autenticação, autorização insuficiente, resposta inválida e tempo
  limite excedido. Erro de TLS MUST NOT ser apresentado como indisponibilidade, e MUST prevalecer sobre
  tempo limite quando a falha ocorrer no handshake.
- **FR-030**: O erro apresentado MUST ser sanitizado **na origem**, antes de deixar o worker: MUST NOT
  conter credencial, token, cabeçalho de autenticação, corpo bruto da resposta nem caminho interno do
  sistema de arquivos do conector, e MUST indicar a ação corretiva. Cada verificação MUST gerar evento
  de auditoria.
- **FR-031**: Sistema MUST NOT oferecer sincronização, importação de inventário, leitura de
  configurações ou disparo de backup pelos conectores. A superfície é exclusivamente de diagnóstico, e
  essa ausência MUST ser verificável por teste de contrato, não apenas declarada.

#### Painel, alertas e métricas

- **FR-044**: Sistema MUST apresentar um painel único com a saúde do cofre, do worker, do banco, da
  trilha e de cada conector registrado, com estado, momento da última verificação e ação sugerida, em
  rótulo textual além da cor.
- **FR-045**: Sistema MUST emitir alerta após **3 falhas consecutivas** do mesmo conector, e MUST
  zerar o contador na primeira verificação bem-sucedida. A regra de três falhas MUST NOT ser aplicada à
  indisponibilidade da trilha de auditoria, que alerta na primeira ocorrência por bloquear operação
  crítica (FR-043 do 1A).
- **FR-046**: Sistema MUST aplicar tempo limite de **5 segundos** por verificação de conector,
  configurável por ambiente, e MUST expor métricas de estado, duração e falhas consecutivas por
  conector.

### Requisitos de Segurança

- **SR-015**: A resolução do valor de um segredo MUST ocorrer **exclusivamente** pelo caminho único
  `apps/web/lib/connectors/secret-bridge.ts`, no fluxo interno de verificação de conector, e somente
  depois dos seis guardas de ADR-0016. Isto substitui, para conectores, a proibição total de resolução
  vigente no 1A (SR-008 de lá), e **não** a afrouxa em nenhum outro caminho.

  O valor MUST viver apenas em memória, pelo tempo da requisição. MUST NOT ser persistido, devolvido em
  resposta HTTP, registrado em log, gravado na trilha, enfileirado, escrito em arquivo ou exposto em
  métrica. MUST ser enviado somente ao worker, pelo canal mTLS interno, e o worker MUST descartá-lo
  imediatamente após a conexão.

  Cada invocação — bem-sucedida ou negada — MUST gerar evento de auditoria sanitizado: quem pediu, de
  qual conector e quando. Nunca o valor.

  MUST NOT existir um segundo chamador da ponte, e essa ausência MUST ser verificada por teste que
  varre a árvore e reprova qualquer outro módulo que a importe. A interface `Vault` MUST permanecer
  **sem método de leitura**: um `read()` ali seria chamável por qualquer módulo, e a garantia viraria
  disciplina de revisão.

  O **worker continua sem alcançar o cofre**: sem OpenBao, sem token, sem variável, sem rota, sem
  cliente. Esta exceção não o autoriza a nada.
- **SR-016**: O erro de conector MUST ser sanitizado no worker, antes de o texto deixar o processo.
  Sanitizar na apresentação protegeria apenas a tela, deixando o valor em claro em log, retentativa e
  exportação.
- **SR-017**: A ausência de superfície de escrita — sincronização, importação e backup — MUST ser
  verificada por teste de contrato que falha se qualquer rota desse tipo passar a existir.
- Todos os requisitos de segurança do 1A permanecem em vigor.

### Key Entities

- **Conector**: registro de um Nautobot ou Oxidized do cliente em um ambiente, com endereço, credencial
  referenciada, estado atual e contador de falhas consecutivas.
- **Resultado de Verificação de Conector**: estado, momento, duração, erro sanitizado e correlação.
  Sujeito à política de retenção por tipo de dado do 1A.

## Success Criteria *(mandatory)*

- **SC-013**: 100% das verificações encerram em até 5 segundos ou com tempo limite classificado.
- **SC-014**: Os sete estados de FR-029 são produzidos e distinguidos em teste, cada um com o conector
  simulado correspondente.
- **SC-015**: Zero ocorrências de credencial, token, cabeçalho de autenticação, corpo bruto ou caminho
  interno em erros de conector exibidos, registrados ou exportados.
- **SC-016**: O alerta é emitido exatamente na terceira falha consecutiva — nunca antes — e encerrado
  na primeira verificação bem-sucedida.
- **SC-017**: O valor da credencial nunca cruza a fronteira do worker para a aplicação, comprovado por
  inspeção da resposta e dos registros em toda a suíte.
- **SC-018**: Nenhuma rota de sincronização, importação ou backup existe, comprovado por teste de
  contrato que falha se alguma passar a existir.

## Limites de Escopo

Fora deste incremento:

- Tudo que o 1A entrega, e que aqui é consumido sem reconstruir.
- Sincronização, importação de inventário, leitura de configurações e backup — Incremento 3.
- Reconciliação com inventário canônico externo — Incremento 3.
- Cadastro de dispositivos, validação de conectividade e descoberta — Incremento 2.
- Conectores além de Nautobot e Oxidized.
- Verificação periódica automática: neste incremento a verificação é disparada por ação humana.

## Assumptions

- O 1A convergiu e entregou escopo, perfis, auditoria com ingestão, cofre e o canal mTLS.
- Existe um Nautobot e um Oxidized alcançáveis no ambiente do piloto; a indisponibilidade deles é caso
  de teste, não bloqueio.
- Conectores simulados cobrindo os sete estados são providos como parte do material de teste.
