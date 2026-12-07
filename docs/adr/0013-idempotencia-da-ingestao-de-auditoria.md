# ADR-0013 — Idempotência da ingestão de auditoria

**Status**: Aceita · **Data**: 2026-08-27 · **Escopo**: Incremento 1A.2
**Origem**: questão Q5 do `research.md` do 1A.2, aprovada pelo responsável pelo produto em 2026-08-27

## Contexto

FR-021 exige que o worker **retenha e reenvie** eventos de auditoria quando a ingestão estiver
indisponível, e que o reenvio **não duplique**. O que identifica um evento como "o mesmo" na segunda
tentativa é decisão de **contrato**, não de implementação: o worker gera o identificador, a ingestão o
usa para deduplicar, e mudar isso depois quebra os dois lados.

O caso que torna a decisão necessária é o reenvio após timeout: a ingestão **recebeu e gravou**, e a
resposta se perdeu. O worker, sem saber, reenvia. Sem deduplicação, o mesmo evento aparece duas vezes
numa trilha que, por construção, não permite apagar (FR-014). A duplicata seria permanente.

### Uma correção ao enunciado da decisão

A decisão aprovada pedia criar `audit-ingest-v2.yaml` com o campo obrigatório `event_id`, sob a
premissa de que o `v1` não o tinha. **Ele já tem**: `event_id` está na lista `required` do `AuditEvent`
desde a publicação em 2026-08-26, com a deduplicação de reenvio descrita na seção de idempotência.

O que faltava era mais estreito: o campo era `type: string` genérico, sem dizer **qual** identificador,
e a resposta ao reenvio não estava especificada.

Com essa constatação, a decisão de versionamento mudou — e está registrada abaixo com a razão.

## Opções consideradas — mecanismo

1. **`event_id` UUID v7 gerado pelo worker**, único na trilha.
2. **Hash do conteúdo do evento** como identificador.
3. **Janela temporal**: ignorar evento "repetido" dentro de N segundos.

## Decisão — mecanismo

Adotar a opção 1: **`event_id` em UUID versão 7, gerado pelo worker**, com unicidade garantida na
trilha.

O worker é a origem do evento, então é quem sabe o que é "o mesmo evento" — nenhuma outra parte tem
essa informação. UUID v7 é ordenável por tempo, coerente com o `correlation_id` que o 1A.1 já usa
(`lib/observability/correlation.ts`), o que mantém um formato só de identificador ordenável em todo o
produto.

**Hash do conteúdo** foi rejeitado porque dois eventos legitimamente idênticos colidiriam: duas recusas
da mesma identidade, pela mesma razão, no mesmo instante, são dois fatos — e um deles seria descartado
como duplicata. Perder a segunda recusa de uma sequência de tentativas é perder justamente o sinal de
que houve insistência.

**Janela temporal** foi rejeitada por depender de relógio sincronizado para uma garantia de
integridade. Com ±60 s de tolerância (ADR-0012), a janela teria de ser maior que a deriva aceita, e aí
descartaria eventos legítimos.

## Decisão — resposta idempotente

O reenvio do mesmo `event_id` **com o mesmo conteúdo** responde **`202` com `duplicates` incrementado**,
nunca `409`.

A distinção importa para o worker: `409` é erro, e um cliente que recebe erro tende a tentar de novo —
o que produziria um laço em que cada tentativa "falha" e cada falha gera nova tentativa. `202` com
contagem de duplicatas diz "recebi, já tinha", e o worker remove o evento da fila com segurança.

Um lote pode conter novos e repetidos ao mesmo tempo; a resposta separa `accepted` de `duplicates`, e
os dois somam o tamanho do lote — salvo o caso de conflito, tratado a seguir.

## Decisão — `event_id` repetido com conteúdo DIFERENTE

Acrescentada em 2026-08-27, por decisão do responsável pelo produto, ao incorporar o item B-007 do
backlog a este incremento. A redação original tratava apenas do reenvio idêntico e deixava este caso
sem resposta — e o silêncio tinha um desfecho ruim embutido.

**O defeito que isto conserta**: com o índice único sozinho, um `event_id` já visto com conteúdo
diferente seria rejeitado pelo banco, e a ingestão o reportaria como `202` com `duplicates`. O worker
leria "recebi, já tinha" e removeria da fila **um evento que nunca foi gravado**. A trilha perderia o
registro, e ninguém saberia — o pior desfecho possível para uma trilha que existe para não perder nada.

Isso não é reenvio. É **colisão ou adulteração**, e merece resposta própria:

| Caso | Resposta |
|---|---|
| Mesmo `event_id`, **conteúdo normalizado idêntico** | `202`, `duplicates` incrementado — reenvio bem-sucedido, o worker remove da fila |
| Mesmo `event_id`, **conteúdo normalizado diferente** | **`409` com `conflito_integridade`** — recusa explícita; o worker **não** remove da fila e **não** tenta de novo em laço |

O `409` que a decisão original rejeitava permanece rejeitado **para o reenvio idêntico**, pela razão que
está escrita acima: laço de tentativas. Aqui ele é o código certo, e o motivo é o oposto — o conflito
**não** se resolve tentando de novo, então o worker deve parar e sinalizar, não insistir.

### Conteúdo normalizado

"Idêntico" precisa ser definido, senão a comparação depende de ordem de chaves em JSON, formatação de
data e espaço em branco — e dois envios do mesmo evento divergiriam por acidente, transformando todo
reenvio em conflito. A **forma canônica** é:

- chaves ordenadas lexicograficamente, em todos os níveis;
- sem espaço em branco insignificante;
- datas em RFC 3339 com deslocamento `Z` e precisão de milissegundos;
- campos ausentes e nulos tratados como equivalentes — omitir e enviar `null` são o mesmo fato;
- **`event_id` excluído** da forma canônica: ele é a chave, não parte do conteúdo comparado;
- campos que a lista de permissão por ação descartaria **já não estão** ali — a comparação acontece
  sobre o que seria gravado, não sobre o que chegou.

Sobre essa forma se calcula **`payload_hash`**, SHA-256 em hexadecimal minúsculo. É ele que é
comparado, não o objeto: comparar o objeto exigiria lê-lo de volta e reconstruí-lo, e o hash resolve em
uma coluna indexada.

**A definição vale para os dois lados, e é a mesma.** Worker (Python) e aplicação (TypeScript)
implementam a mesma canonicalização, e existe **teste de paridade** que alimenta os dois com os mesmos
vetores e exige o mesmo hash. Sem esse teste, uma divergência de implementação faria todo reenvio
legítimo virar conflito de integridade — o modo de falha mais barulhento e mais confuso possível.

### Versionamento do payload

`payload_schema_version` acompanha o hash. Quando a forma canônica mudar — campo novo que passa a
entrar na comparação, mudança de precisão de data —, hashes calculados sob versões diferentes **não são
comparáveis**, e tratá-los como diferentes produziria conflito falso em massa durante uma atualização.

A regra: **hashes de versões diferentes não geram conflito.** Um `event_id` repetido cujo
`payload_schema_version` difere do persistido é tratado como reenvio idêntico — a comparação não é
possível, e recusar seria pior que aceitar, porque durante uma atualização os dois lados rodam versões
diferentes por algum tempo (é a pergunta CHK001 do checklist, e esta é a resposta dela para a ingestão).

### O evento de segurança

O conflito é sinal, não ruído: alguém reusou um identificador. Gera evento de segurança próprio
(`audit.integrity_conflict`), com o `event_id`, o hash recebido, o hash persistido e a identidade de
serviço verificada — **nunca o conteúdo divergente**, que é dado não confiável de origem possivelmente
comprometida.

Se a trilha estiver disponível, o evento entra nela. Se não, entra na **fila com falha fechada**, pelo
mesmo caminho de FR-021 — perder justamente o registro de uma adulteração porque a trilha estava fora
seria o inverso do que a falha fechada existe para garantir.

## Decisão — versionamento do contrato

**Refinar o `audit-ingest-v1.yaml`, sem criar `v2`.** A mudança é:

- `event_id` ganha `format: uuid` e a exigência de **versão 7** na descrição;
- a resposta ao reenvio passa a estar especificada explicitamente;
- a semântica de `duplicates` fica declarada.

Isso é **aditivo e compatível**: nenhum campo é removido, nenhum tipo é estreitado de forma que
invalide um payload antes válido — um UUID v7 já satisfazia `type: string`. E há uma razão mais
decisiva: **o contrato não tem consumidor**. O worker ainda não foi escrito. Criar um `v2` para depois
descontinuar um `v1` que ninguém implementou seria cerimônia de compatibilidade sobre um vazio.

A regra do Princípio IV — contratos versionados, quebra exige aprovação e nota de migração — continua
valendo integralmente. Ela existe para proteger consumidores; onde não há consumidor, o que ela pede é
que a decisão seja registrada, e é o que este ADR faz.

**Quando um `v2` será necessário**: se o formato de `event_id` mudar depois de o worker existir em
produção, se `claimed_org_id` deixar de ser aceito, ou se a resposta ao reenvio **idêntico** deixar de
ser `202`. Aí haverá consumidor, e a compatibilidade deixa de ser hipotética. Acrescentar o desfecho de
conflito não entra nessa lista: nenhum payload antes válido passa a ser inválido, e nenhum cliente
existente muda de comportamento — porque não há cliente existente.

## Trade-offs e impacto

**Segurança**: positivo. Sem deduplicação, um atacante com acesso ao canal poderia inflar a trilha
reenviando o mesmo evento — não corromperia o registro, mas enterraria o sinal em ruído. O índice único
torna isso inócuo.

O ponto de atenção: `event_id` é gerado pelo worker, e um worker comprometido poderia **reusar** um id
para impedir que um evento novo seja gravado — a ingestão o veria como duplicata. A mitigação não está
aqui, está na fronteira: um worker comprometido já é falha de FR-032 e FR-033, e o `event_id` não
piora nem melhora esse cenário.

**Desempenho**: um índice único em `audit_log.event_id`, que é `NULL` para eventos originados na
aplicação. Índice parcial (`WHERE event_id IS NOT NULL`) evita custo sobre a maioria das linhas.

**Escalabilidade**: UUID v7 é ordenável por tempo, então o índice não fragmenta como aconteceria com
v4 — inserções ficam na cauda do índice em vez de espalhadas.

**Operação**: o operador que investiga uma lacuna na trilha ganha um identificador estável para
correlacionar o que o worker diz ter enviado com o que a trilha diz ter recebido.

## Consequências

- `audit_log` ganha `event_id text UNIQUE`, nulo para eventos da aplicação, com índice parcial, mais
  `payload_hash` e `payload_schema_version` — os dois nulos para eventos originados na aplicação, que
  nascem dentro da transação e não têm reenvio nem conflito possível.
- `audit-ingest-v1.yaml` é refinado: formato do `event_id`, resposta idempotente, semântica de
  `duplicates`. Versão do documento passa a `1.1.0` — mudança aditiva, sem `v2`.
- O worker gera `event_id` no momento em que o evento **ocorre**, não no momento do envio. Gerar no
  envio faria cada tentativa produzir um id novo, e a deduplicação nunca funcionaria.
- A fila local do worker guarda o `event_id` junto com o evento, e é isso que sobrevive ao reinício do
  contêiner (ADR-0010).
- O teste de reenvio sem duplicação é obrigatório, e precisa cobrir o caso difícil: ingestão que grava
  e perde a resposta.
- O teste de **conflito de integridade** é igualmente obrigatório: mesmo `event_id`, conteúdo
  diferente, e a confirmação de que a resposta **não** é `202`.
- O teste de **paridade da canonicalização** entre TypeScript e Python é obrigatório, e roda nos dois
  runtimes sobre os mesmos vetores.
- O contrato `audit-ingest-v1.yaml` passa a `1.2.0`: acrescenta `payload_hash`,
  `payload_schema_version` e o desfecho `409 conflito_integridade`. Aditivo, e ainda sem consumidor —
  vale o mesmo raciocínio que dispensou o `v2` em 1.1.0.
