# ADR-0006 — Armazenamento compartilhado para identificadores de job e idempotência

**Status**: Aceita · **Ativada no Incremento 2** em 2026-08-31 · **Data**: 2026-08-26
**Escopo**: Incremento 2 (validação de dispositivo e descoberta)

> **Adiamento (2026-08-26 → 2026-08-31)** — válido até a primeira operação que abre sessão em
> equipamento de terceiro. O Incremento 1 (1A.1 + 1A.2 + 1B) convergiu sem essa operação; preflight e
> verificação de conector não exigiam `jti` consumível nem lock distribuído.
>
> **Ativação (2026-08-31)** — decisão de produto aprovada: Redis entra no Compose como **quinto**
> serviço, com persistência, para: (1) `jti` consumidos e resposta idempotente (FR-031, SR-007);
> (2) lock por `device_id` durante validação simultânea; (3) falha fechada se indisponível (FR-032).
> Até a implementação do Incremento 2, `deploy/compose` **ainda não** inclui Redis — a ativação é
> decisão fechada, implementação pendente.
**Origem**: pergunta deixada em aberto no item CHK046 do gate de qualidade

## Contexto

O ADR-0004 estabeleceu que o escopo viaja até o worker como declaração assinada de curta validade,
com identificador único (`jti`) que o worker recusa quando já consumido. Ficou em aberto **onde** esse
registro de identificadores consumidos vive quando o worker tem mais de uma réplica: em memória de
processo, duas réplicas aceitariam o mesmo token e a garantia de execução única deixaria de existir
exatamente sob a condição em que ela mais importa — concorrência.

## Opções consideradas

1. Memória do processo, aceitando a perda de garantia sob múltiplas réplicas.
2. Tabela no PostgreSQL já existente na instalação.
3. Redis compartilhado, com expiração nativa por chave.

## Decisão

Adotar a opção 3. Os identificadores consumidos vivem em Redis compartilhado entre as réplicas do
worker, com prazo de vida **igual ou superior à validade da declaração assinada** — nunca menor, sob
pena de abrir uma janela em que um token ainda válido volta a ser aceito.

O registro guarda também o resultado do job, de modo que reapresentar o mesmo identificador devolve o
resultado anterior em vez de reexecutar: a garantia é de execução no máximo uma vez, com resposta
idempotente, e não apenas de recusa.

Quando o Redis estiver indisponível, o worker **recusa** os jobs em vez de executá-los sem garantia —
falha fechada, não aberta.

## Trade-offs e impacto

**Segurança**: positivo e determinante. É o que faz a proteção contra reapresentação valer sob
concorrência real. A escolha de falhar fechado é deliberada: executar sem a garantia converteria uma
indisponibilidade de infraestrutura em risco de reexecução.

**Desempenho**: positivo. Verificação e gravação em memória, fora do caminho transacional do banco.
A expiração nativa por chave dispensa rotina de limpeza.

**Escalabilidade**: positivo. É justamente o que permite escalar o worker horizontalmente sem perder
a garantia — o motivo pelo qual a opção 1 foi descartada.

**Operação**: negativo e concreto. É o **quinto** componente da instalação, depois de aplicação,
worker, PostgreSQL e cofre. Precisa de persistência configurada — um Redis puramente em memória
perde os identificadores em reinício, reabrindo a janela de reapresentação — e entra no procedimento
de backup, monitoração e atualização. Para uma instalação no ambiente do cliente, cada componente a
mais é custo real de implantação e de suporte.

A opção 2 evitaria esse custo reaproveitando o PostgreSQL. Foi descartada por colocar escrita de alta
frequência e vida curta no mesmo banco que guarda a trilha de auditoria imutável, misturando perfis de
carga muito distintos e exigindo rotina própria de expurgo — que a expiração nativa do Redis resolve
sem código.

## Consequências

- `deploy/compose` ganha o serviço Redis com persistência habilitada.
- A indisponibilidade do Redis vira estado de saúde visível ao operador (FR-036) e origem de alerta
  (FR-035), porque ela bloqueia jobs.
- O prazo de vida das chaves fica acoplado à validade da declaração assinada: alterar uma exige
  revisar a outra, e o teste precisa cobrir a relação, não apenas os valores.
- A tolerância de relógio entre aplicação e worker precisa ser declarada, já que expiração de token e
  expiração de chave são avaliadas em processos diferentes.
