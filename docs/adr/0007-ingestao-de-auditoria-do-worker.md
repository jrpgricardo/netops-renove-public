# ADR-0007 — Ingestão de eventos de auditoria originados no worker

**Status**: Aceita · **Data**: 2026-08-26 · **Escopo**: Incremento 1
**Origem**: bloqueador B1 do relatório `/speckit-analyze`

## Contexto

O ADR-0002 e o contrato do worker afirmam que ele **não acessa o banco**. Ao mesmo tempo, a spec exige
que "recusa na fronteira interna" esteja na trilha e que "toda recusa seja registrada". As recusas mais
críticas — canal não autenticado, identidade não reconhecida, escopo divergente — acontecem **dentro do
worker**, antes de qualquer resposta útil. Nada no desenho dizia como elas chegavam à trilha, e se o app
apenas registrasse o que o worker responde, uma recusa por identidade forjada poderia não gerar registro
algum: exatamente o caso que mais importa.

Há um segundo problema, mais sutil. Um evento de recusa carrega um escopo alegado pelo remetente. Se a
plataforma gravasse esse escopo sem verificar, um atacante escolheria em qual organização plantar o
registro — transformando a trilha de auditoria em superfície de injeção.

## Opções consideradas

1. Dar ao worker acesso direto ao banco para escrever na trilha.
2. Fila intermediária entre worker e aplicação.
3. Endpoint interno de ingestão na aplicação, protegido por mTLS e identidade de serviço.
4. O app grava um registro no despacho e outro no desfecho; despacho órfão indica recusa não respondida.

## Decisão

Adotar a opção 3, com uma regra explícita de derivação de escopo.

O worker envia eventos append-only para um endpoint interno de ingestão da aplicação, pelo mesmo canal
mTLS já exigido, com identidade de serviço verificada. A aplicação continua sendo a única a escrever no
banco.

**A regra de escopo é a parte que importa**, e é o que distingue esta decisão de uma simples rota nova:

- Quando a identidade e o escopo do solicitante **não** puderem ser verificados — canal recusado,
  identidade desconhecida, requisição malformada — o evento é gravado em **escopo de sistema**, com
  dados mínimos, e **não recebe organização nem ambiente**. Um evento sem escopo verificável é um fato
  sobre a instalação, não sobre um cliente.
- Quando puderem ser verificados, o evento é gravado no escopo verificado.
- Divergência entre o escopo alegado pelo remetente e o verificado resulta em escopo de sistema **com a
  divergência anotada** — nunca no escopo alegado.

Indisponibilidade da trilha faz operações críticas **falharem fechadas**. O worker retém e reenvia seus
eventos, e o reenvio do mesmo evento não duplica.

## Trade-offs e impacto

**Segurança**: é o ponto da decisão. Fecha a lacuna de recusas não auditadas e, ao derivar o escopo da
verificação em vez do que o remetente alega, impede que a trilha vire alvo de injeção. Falhar fechada
converte uma indisponibilidade em recusa, e não em operação sem rastro.

**Desempenho**: uma chamada interna adicional por evento de recusa. Recusa é caminho de exceção, não o
caminho comum — irrelevante.

**Escalabilidade**: neutro. O endpoint é interno e o volume acompanha o de falhas.

**Operação**: negativo e concreto. A trilha vira dependência de disponibilidade das operações críticas:
banco indisponível passa a derrubar autenticação e operações de credencial, em vez de degradá-las. É a
troca deliberada de disponibilidade por auditabilidade, e precisa estar visível na saúde de componentes,
porque o operador vai encontrar esse modo de falha.

A opção 1 foi rejeitada por dar ao processo que fala com a rede do cliente uma credencial de escrita no
banco — exatamente o que a separação de ADR-0002 existe para evitar. A opção 2 acrescenta um componente
para um volume que não justifica fila. A opção 4 é mais barata, mas registra apenas a *ausência* de um
desfecho: não distingue recusa por identidade forjada de queda de rede, e não carrega o motivo.

## Consequências

- Novo contrato `contracts/audit-ingest-v1.yaml`, versionado como os demais.
- `audit_log` passa a admitir escopo de sistema: organização e ambiente explicitamente vazios, nunca
  preenchidos por inferência.
- A saúde da trilha entra na superfície de produto, porque a indisponibilidade dela bloqueia operações.
- O worker ganha uma fila local de reenvio com deduplicação por identificador de evento.
