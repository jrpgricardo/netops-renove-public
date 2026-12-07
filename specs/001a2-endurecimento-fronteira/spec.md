# Feature Specification: Endurecimento e Fronteira de Execução (1A.2)

**Feature Branch**: `001a2-endurecimento-fronteira`

**Created**: 2026-08-26

**Status**: Draft — **bloqueado até a convergência do 1A.1**

**Input**: Incremento 1A.2 — Endurecimento e fronteira de execução: mTLS e identidade de serviço API ↔ worker; endpoint interno de ingestão de auditoria; preflight sem materialização de segredo; retenção operacional completa; health check de escrita da trilha; alerta imediato e runbook para indisponibilidade; controles avançados de disponibilidade e testes de falha fechada.

## Dependência do 1A.1

Este incremento **não é implementável isoladamente**. Ele consome, sem reconstruir, tudo que a
[Fundação Operacional Mínima](../001a1-fundacao-operacional-minima/spec.md) entrega: escopo por
organização e ambiente, autenticação, perfis com negação por padrão, isolamento no banco, cofre com
credenciais por referência e trilha append-only gravada na mesma transação da operação.

Por decisão registrada, **nenhuma tarefa deste incremento é gerada antes da convergência do 1A.1**, e
o plano detalhado também não.

## O que este incremento acrescenta, e por quê

O 1A.1 entrega controles **corretos**. Este incremento os torna **resilientes**, e abre a fronteira de
execução que o produto vai precisar.

A garantia de falha fechada do 1A.1 (FR-047 de lá) vale por construção: registro e operação na mesma
transação. Ela **não** cobre dois casos, e é isso que traz o 1A.2:

1. **Eventos originados fora do processo da aplicação.** Quando o worker existir, suas recusas
   acontecem antes de qualquer transação da aplicação — precisam de um caminho próprio, com o escopo
   derivado da identidade verificada e nunca do que o remetente alega.
2. **Incapacidade de persistir que não se manifesta como erro de transação.** Disco cheio, permissão
   revogada e réplica somente-leitura respondem a uma conexão e falham na escrita. Sem sondagem que
   escreva, a plataforma para com o painel verde.

## Convenção de numeração

Identificadores são estáveis em toda a Fase 1 e nunca reutilizados. Cada requisito mantém o número que
tinha quando foi escrito.

| Faixa | Origem |
|---|---|
| FR-017 a FR-021, FR-032 a FR-035, FR-038, FR-039, FR-041 a FR-043 | Incremento 1A, mesmos números |
| SR-005, SR-006, SR-009 | idem |
| SC-006, SC-007, SC-008, SC-011, SC-012 | idem |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Fronteira autenticada e preflight (Priority: P1)

A camada de aplicação e o worker passam a existir como dois processos que falam por um canal
autenticado nos dois sentidos. O worker não executa nada contra equipamento: confirma que **poderia**
agir, verificando a referência de credencial no cofre sem jamais ler o valor.

**Why this priority**: sem o canal autenticado, o worker aceitaria chamada de qualquer coisa que
alcance a rede interna. É também o pré-requisito de tudo que vem depois no produto.

**Independent Test**: chamar o worker sem certificado, com certificado de outra autoridade e com
certificado expirado; confirmar recusa sem execução em cada caso; e confirmar, na trilha do cofre, que
o preflight não gerou nenhuma leitura de valor.

**Acceptance Scenarios**:

1. **Given** um cliente sem certificado emitido pela autoridade interna, **When** tenta conectar,
   **Then** a conexão é recusada no estabelecimento do canal.
2. **Given** um certificado expirado, inválido, revogado ou de outra autoridade, **When** a falha
   ocorre em qualquer ponta, **Then** o resultado é erro de TLS ou certificado, com mensagem que
   aponta o certificado — **nunca** apresentado como indisponibilidade.
3. **Given** uma identidade de serviço reconhecida mas sem autorização para a operação, **When** a
   requisição chega, **Then** é recusada sem execução e registrada.
4. **Given** um operador autorizado, **When** dispara um preflight, **Then** a **aplicação** verifica a
   existência da referência e a **autorização de política** no cofre, respondendo se poderia agir —
   sem ler o valor e sem abrir conexão com equipamento.
5. **Given** a política do cofre negando o caminho pedido, **When** o preflight roda, **Then** o
   resultado distingue "política negou" de "referência inexistente" e de "cofre indisponível".
6. **Given** certificados de serviço próximos do vencimento, **When** o limiar é atingido, **Then** a
   plataforma alerta antes da expiração.

---

### User Story 2 - Ingestão de auditoria e falha fechada estendida (Priority: P2)

As recusas que acontecem dentro do worker chegam à trilha, com o escopo derivado da identidade
verificada. Quando a trilha não pode persistir, operações críticas param — inclusive as que não
compartilham transação com ela.

**Why this priority**: sem este caminho, a recusa que mais importa — identidade forjada — é a que não
deixa registro. Depende da fronteira da US1.

**Independent Test**: provocar recusa por canal não autenticado, por identidade desconhecida e por
escopo divergente, confirmando que as três chegam à trilha com o escopo correto; e derrubar a trilha
para confirmar que operações críticas são recusadas.

**Acceptance Scenarios**:

1. **Given** o worker recusando por falha de canal ou identidade não reconhecida, **When** a recusa
   ocorre, **Then** o evento chega à trilha em **escopo de sistema**, com dados mínimos, **sem**
   atribuir organização nem ambiente.
2. **Given** o worker recusando com identidade e escopo verificados, **When** a recusa ocorre,
   **Then** o evento é registrado no escopo verificado.
3. **Given** um remetente alegando organização diferente da verificada, **When** o evento chega,
   **Then** vai para escopo de sistema **com a divergência anotada** — nunca no escopo alegado.
4. **Given** a trilha indisponível, **When** uma operação crítica é tentada, **Then** ela falha
   fechada.
5. **Given** o endpoint de ingestão indisponível, **When** o worker precisa registrar uma recusa,
   **Then** ele retém e reenvia, e o reenvio do mesmo evento não duplica.

---

### User Story 3 - Sondagem, alerta e retenção completa (Priority: P3)

A plataforma passa a saber se consegue escrever na trilha, e não apenas se alcança o banco. A
indisponibilidade alerta na primeira ocorrência e aponta um runbook. A retenção deixa de ser um prazo
único e passa a cobrir tipos de dado.

**Why this priority**: fecha a lacuna entre "o banco responde" e "a trilha funciona", e completa a
política de retenção que o 1A.1 entregou no mínimo.

**Independent Test**: pôr o banco em somente-leitura e revogar a permissão de escrita, confirmando que
a sondagem detecta os dois embora a conexão responda; configurar sobrescrita de retenção com prazo
menor que o padrão e confirmar que prevalece o mais longo.

**Acceptance Scenarios**:

1. **Given** o banco aceitando conexão mas incapaz de persistir, **When** a sondagem roda, **Then**
   ela detecta a incapacidade, porque testa a **escrita** e não apenas a conectividade.
2. **Given** a trilha indisponível, **When** a primeira ocorrência é detectada, **Then** o alerta sai
   de imediato, sem esperar falhas consecutivas, e aponta o runbook.
3. **Given** um tipo de dado sob exigência regulatória com prazo maior que o padrão, **When** a
   sobrescrita é configurada, **Then** prevalece o prazo mais longo aplicável.
4. **Given** uma sobrescrita com prazo **menor** que o padrão, **When** aplicada, **Then** ela não
   encurta a retenção.
5. **Given** sessões encerradas e registros de execução vencidos, **When** o expurgo roda, **Then**
   são descartados conforme a política do seu tipo, com o resultado registrado na trilha.
6. **Given** os componentes da instalação, **When** o operador autorizado consulta a saúde, **Then**
   vê cofre, worker, banco e trilha com estado e momento da última verificação.

---

### Edge Cases

- Certificado de serviço prestes a expirar: alerta antes do vencimento.
- Relógios fora de sincronia entre os serviços: tolerância declarada; fora dela, a validação falha com
  causa informada.
- Fila local de reenvio do worker saturada: definida por limite explícito, com o comportamento no
  limite documentado.
- Trilha restabelecida após indisponibilidade: os eventos retidos são reenviados sem duplicar, e a
  lacuna de tempo fica evidente na própria trilha.
- Operador tentando desligar a falha fechada para restaurar disponibilidade: não existe interruptor;
  o runbook diz explicitamente que essa não é a saída.
- A própria sondagem falhando por motivo transitório: comportamento definido antes de disparar alerta
  e bloquear operações.
- Descarte interrompido no meio: a trilha registra o que efetivamente saiu.

## Requirements *(mandatory)*

### Functional Requirements

#### Fronteira entre camada de aplicação e worker

- **FR-032**: A comunicação entre a camada de aplicação e o worker MUST usar autenticação mútua de
  canal, aceitando apenas certificados emitidos pela autoridade interna da instalação, e MUST recusar
  o estabelecimento do canal em qualquer outro caso.
- **FR-033**: A identidade de serviço do chamador MUST ser verificada antes de qualquer trabalho, e
  identidade não reconhecida ou não autorizada MUST ser recusada, com a recusa registrada por FR-019.
  A verificação contra o registro de identidades autorizadas é feita **pela aplicação**, porque o
  registro vive no banco e FR-019 proíbe o worker de acessá-lo; o worker MUST validar a cadeia mTLS e
  uma **declaração assinada de curta validade** emitida pela aplicação — assinatura, expiração e
  audiência —, e MUST NOT aceitar escopo ou permissão vindos soltos no corpo da requisição (ADR-0010).

  *Revisão de 2026-08-27*: a redação anterior atribuía a verificação ao worker e adiava a declaração
  assinada para o Incremento 2. As duas coisas juntas eram incompatíveis com FR-019 — verificar exigia
  o banco. A declaração assinada foi antecipada para cá; é ela que torna a divisão possível.
- **FR-034**: Falha de TLS ou de certificado MUST ser classificada como estado próprio, com mensagem
  que identifica o certificado e a ação corretiva, e MUST NOT ser apresentada como indisponibilidade do
  destino. Sistema MUST alertar a 30 dias do vencimento e em nível crítico a 7 dias.
- **FR-035**: Sistema MUST oferecer uma verificação de preflight que confirma a **existência da
  referência** de credencial e a **autorização de política** no cofre. MUST NOT ler nem materializar o
  valor, e MUST NOT abrir conexão com equipamento. O resultado MUST distinguir apto, referência
  inexistente, política negou e cofre indisponível. A verificação MUST ser executada pela **aplicação**:
  o worker não alcança o cofre pela rede e não recebe credencial dele, de modo que a ausência de leitura
  de valor por parte do worker vale por construção, e não por política de mínimo privilégio que alguém
  possa afrouxar depois (ADR-0010, revisão de 2026-08-27).

#### Ingestão de auditoria originada fora da aplicação

- **FR-019**: Sistema MUST expor um endpoint interno de ingestão de eventos de auditoria, protegido
  por autenticação mútua de canal e identidade de serviço verificada, aceitando eventos somente-adição.
  O worker MUST NOT acessar o banco diretamente.
- **FR-020**: O escopo de um evento ingerido MUST vir da verificação: escopo **não** verificável grava
  em **escopo de sistema**, com dados mínimos e sem organização nem ambiente; escopo verificável grava
  no escopo verificado. Divergência entre alegado e verificado MUST resultar em escopo de sistema com a
  divergência anotada.
- **FR-021**: Quando a trilha estiver indisponível, operações críticas MUST **falhar fechadas**,
  inclusive as que não compartilham transação com ela. Eventos originados no worker MUST ser retidos e
  reenviados, sem duplicar. O reenvio do **mesmo** evento — identificador e conteúdo canônico iguais —
  MUST ser aceito como duplicata, para que o worker o remova da fila com segurança. Um identificador já
  visto com **conteúdo diferente** não é reenvio: MUST ser **recusado com código próprio de conflito
  de integridade**, sem gravar, e MUST gerar evento de segurança que **sobrevive à recusa** — inclusive
  quando a própria trilha estiver indisponível, caso em que o evento entra na retenção com falha
  fechada. Tratar o conflito como duplicata faria o worker descartar da fila um evento que nunca foi
  gravado, e a trilha perderia o registro sem que ninguém soubesse.

#### Retenção operacional completa

- **FR-017**: Sistema MUST permitir sobrescrever a política de retenção padrão **por tipo de dado ou de
  evento** quando houver exigência regulatória, contratual ou operacional. Quando mais de um prazo se
  aplicar, MUST prevalecer o mais longo. Toda alteração MUST ser auditada.
- **FR-018**: A política MUST cobrir sessões encerradas, registros de execução e demais dados
  operacionais, com expurgo efetivo e resultado registrado na trilha.

#### Sondagem, alertas e disponibilidade

- **FR-041**: A trilha MUST ter meta de disponibilidade de **99,9% na janela operacional acordada**,
  superior aos 99% do plano de controle. Como FR-021 faz operações críticas falharem fechadas, a
  disponibilidade da trilha é o **teto** da do plano de controle.
- **FR-042**: Sistema MUST expor verificação de saúde dedicada que confirma a **capacidade de
  persistir** — escrita de sondagem em transação revertida — e não apenas a conectividade.
- **FR-043**: A indisponibilidade da trilha MUST gerar alerta na **primeira ocorrência**, apontando o
  runbook operacional, que MUST documentar diagnóstico, contenção, restabelecimento e o que **não**
  fazer: desligar a falha fechada produziria operação crítica sem registro.

#### Observabilidade

- **FR-038**: Sistema MUST expor métricas com os limiares iniciais, configuráveis por ambiente: p95 da
  API interna ≤ 500 ms excluindo dependência indisponível; disponibilidade do plano de controle de 99%
  na janela acordada; disponibilidade da trilha de 99,9% na mesma janela.
- **FR-039**: Saúde do cofre, do worker, do banco e da trilha MUST ser superfície de produto visível ao
  operador autorizado.

### Requisitos de Segurança

- **SR-005**: Eventos de auditoria originados fora da camada de aplicação MUST ser aceitos apenas por
  canal com autenticação mútua e identidade verificada. O escopo MUST vir da verificação, e **nunca**
  do que o remetente alega.
- **SR-006**: Indisponibilidade da trilha MUST provocar falha fechada em operações críticas.
- **SR-009**: Sessões, registros de execução e demais dados operacionais MUST ter prazo configurável e
  descarte efetivo. Retenção MUST NOT ser meio de contornar a imutabilidade.
- Todos os requisitos de segurança do 1A.1 permanecem em vigor. Em particular, SR-008 de lá — nenhum
  componente lê valor de segredo — continua valendo aqui: o preflight verifica política, não lê.

### Key Entities

- **Declaração de Identidade de Serviço**: identidade extraída do certificado do chamador, verificada
  contra a lista de autorizadas. É a fonte do escopo de um evento ingerido.
- **Sondagem de Trilha**: verificação periódica que confirma a capacidade de persistir.
- **Política de Retenção por Tipo**: sobrescrita do prazo padrão do 1A.1, prevalecendo o mais longo.

## Success Criteria *(mandatory)*

- **SC-006**: 100% das recusas ocorridas no worker chegam à trilha com o escopo correto, e **zero**
  eventos recebem organização ou ambiente não verificados.
- **SC-007**: 100% das falhas de TLS ou certificado são apresentadas como erro de certificado; nenhuma
  como indisponibilidade.
- **SC-008**: A API interna responde em p95 ≤ 500 ms excluindo dependência indisponível, e o plano de
  controle sustenta 99% na janela acordada.
- **SC-011**: 100% dos tipos de dado sujeitos a retenção têm política aplicada e expurgo verificável,
  com o resultado na trilha.
- **SC-012**: A trilha sustenta 99,9% na janela acordada, e 100% das indisponibilidades geram alerta na
  primeira ocorrência com o runbook referenciado.

## Limites de Escopo

Fora deste incremento:

- Tudo que o 1A.1 entrega, consumido aqui sem reconstruir.
- Conectores, painel de conectores e alertas por falha consecutiva — 1B.
- Declaração de escopo assinada, idempotência e armazenamento compartilhado — Incremento 2.
- Cadastro de dispositivos, validação e descoberta — Incremento 2.

## Assumptions

- O 1A.1 convergiu.
- A autoridade certificadora interna é emitida e rotacionada pelo procedimento de implantação.
- A janela operacional acordada é definida no contrato do piloto.
- O ambiente de teste permite pôr o banco em somente-leitura e revogar permissões, para exercitar a
  sondagem.
