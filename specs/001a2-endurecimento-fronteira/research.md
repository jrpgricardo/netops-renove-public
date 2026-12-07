# Research — Endurecimento e Fronteira de Execução (1A.2)

**Data**: 2026-08-27 · **Fase 0** do [plan.md](./plan.md)

As quatro decisões abaixo foram tomadas pelo responsável pelo produto em 2026-08-27, depois que a
apresentação de escopo do 1A.2 as levantou como pendências que bloqueavam o planejamento. Este
documento registra o que foi decidido, por quê, e o que foi rejeitado — inclusive o que a decisão
custa.

---

## D1 · Worker em Python isolado, em contêiner próprio

**Decisão**: implementar o worker como serviço Python 3.12 independente, em contêiner próprio, como
base para Nornir/NAPALM e integrações NetOps futuras. A fronteira com a aplicação usa contratos
versionados, mTLS, identidade de serviço e mínimo privilégio.

**Racional**:

O produto precisa de Nornir e NAPALM — são as bibliotecas de referência para automação multivendor, e
ambas são Python. Não há equivalente em TypeScript com a mesma cobertura de fabricantes. Isso torna o
segundo runtime inevitável; a pergunta real era *quando*.

Criar a fronteira agora, com o worker fazendo **pouco** — verificar identidade, responder preflight,
emitir evento de auditoria — é o momento de menor risco. Cada uma dessas três coisas é verificável sem
tocar em equipamento de rede. Se a fronteira nascesse junto com a execução real, o primeiro teste dela
seria também o primeiro comando enviado a um switch de cliente.

**Alternativas consideradas**:

- **Manter tudo em TypeScript.** Adiaria o segundo runtime, ao custo de reimplementar Nornir/NAPALM ou
  fazer ponte para eles depois. Trocaria um runtime a mais hoje por uma reescrita amanhã.
- **Worker como processo dentro do contêiner da aplicação.** Mais simples de implantar, e destrói a
  propriedade que justifica a fronteira: dois processos no mesmo contêiner compartilham sistema de
  arquivos e rede local, e o "mTLS" entre eles seria cerimônia sem isolamento.
- **Esperar o Incremento 2**, quando a execução existir. Rejeitada porque a fronteira é pré-requisito
  de FR-019 e FR-020 — a ingestão de auditoria não tem de onde vir sem um worker que a origine.

**Consequências que precisam de ADR** (ADR-0010):

- ciclo de vida: como o worker sobe, como se declara pronto, o que acontece quando cai no meio de um
  preflight;
- escalabilidade: um worker por instalação ou vários; se vários, como a identidade os distingue;
- isolamento: o worker **não acessa o banco** (FR-019), então todo estado dele é local ou vem da
  aplicação pela fronteira;
- o que o worker **não** faz neste incremento: nada contra equipamento, nenhuma leitura de segredo.

---

## D2 · Alertas por painel e webhook HTTPS configurável

**Decisão**: alerta visível no painel da plataforma **e** webhook HTTPS configurável por organização e
ambiente. O webhook tem entrega auditável, tentativas com backoff, timeout, estado de entrega e
payload sanitizado. Integrações diretas com ITSM, Slack, Teams, e-mail, WhatsApp e Telegram ficam
**fora** deste incremento.

**Racional**:

FR-043 exige alerta na **primeira ocorrência** de indisponibilidade da trilha. Um alerta que só existe
no painel não acorda ninguém às 3h — e a trilha é o teto da disponibilidade de todo o plano de
controle (FR-041). Ao mesmo tempo, integrar diretamente com cinco ou seis canais externos
multiplicaria contratos, credenciais e modos de falha antes de o mecanismo de alerta estar provado.

O webhook é o denominador comum: qualquer um desses destinos consome webhook, e a plataforma passa a
ter **um** caminho de saída para manter, testar e auditar em vez de seis.

**Alternativas consideradas**:

- **Só painel.** Rejeitada por FR-043: alerta que exige alguém olhando não é alerta.
- **Integração direta com ITSM/Slack/Teams agora.** Cada uma traz autenticação própria, formato
  próprio, limite de taxa próprio e modo de falha próprio. Seis integrações imaturas valem menos que um
  webhook maduro, e o cliente que precisa de Slack pode ligar o webhook a um receptor de Slack.
- **E-mail.** Exige SMTP configurado no ambiente do cliente, que numa instalação sem saída para a
  internet é justamente o que pode não existir.

**O que o ADR-0011 precisa fixar**:

- **allowlist de destino** por organização e ambiente — esta é a primeira saída de rede iniciada pela
  plataforma, e um webhook apontado para qualquer host é exfiltração com outro nome;
- política de tentativa: quantas, com que backoff, com que timeout, e quando desiste;
- **o que é sanitizado**: o payload carrega metadado de alerta — componente, estado, momento, escopo —
  e nunca conteúdo de auditoria nem valor de segredo. Passa pela mesma redação por lista de permissão
  que a trilha usa, e o que não couber na lista não é enviado;
- estado de entrega consultável: quem investiga um alerta perdido precisa saber se ele saiu, falhou ou
  está em tentativa;
- **isolamento**: o alerta de um tenant nunca alcança o endpoint de outro.

---

## D3 · Janela operacional 8x5 para o piloto

**Decisão**: para o piloto, janela de segunda a sexta, **08:00–18:00**, no fuso horário configurado do
cliente, **excluindo janelas de manutenção aprovadas**. A meta de 99,9% da trilha (FR-041) e a de 99%
do plano de controle (FR-038) são calculadas **somente** dentro dessa janela. O modelo permite evoluir
para 24x7 sem reescrever a medição.

**Racional**:

FR-041 e SC-012 medem disponibilidade "na janela operacional acordada", e a spec do 1A.1 registrava que
a janela seria definida com o 1A.2 — não era dado herdado, era pendência.

8x5 corresponde ao uso real do piloto: o 1A.1 e o 1A.2 entregam **administração**, não operação de NOC
24 horas. A primeira demonstração de valor operacional contínuo é do 1B. Prometer 99,9% em 24x7 para um
sistema que ninguém usa de madrugada seria uma meta que não descreve nada — e que obrigaria plantão
para sustentar um número sem consequência.

O ponto que exige cuidado: **99,9% em 8x5 são cerca de 13 minutos por trimestre**, não os ~2 minutos
que 99,9% de 24x7 dariam no mesmo período. A janela menor torna a meta mais fácil, e isso precisa estar
escrito para que ninguém a leia como equivalente.

**Alternativas consideradas**:

- **24x7 desde o piloto.** Meta honesta só com plantão que o piloto não tem. Prometer e não sustentar é
  pior que acordar menos.
- **Sem janela, medindo tudo.** Contaria como indisponibilidade a manutenção aprovada e as noites em
  que ninguém usa — inflando o número sem informar nada sobre a experiência de quem opera.
- **Janela por organização.** Mais fiel ao contrato de cada cliente, e prematuro: com uma instalação
  piloto, é complexidade sem demanda. O modelo do ADR-0012 deve **permitir** isso depois.

**O que o ADR-0012 precisa fixar**:

- o que conta como indisponibilidade da trilha: incapacidade de persistir, e não a latência alta;
- como a manutenção aprovada é declarada e excluída — se for retroativa, vira desculpa;
- **como o cálculo evolui para 24x7** sem reescrever a métrica: a janela é parâmetro, não constante
  embutida;
- o fuso é o **configurado do cliente**, o que significa que a instalação precisa ter esse dado — e ele
  não existe hoje no modelo de organização.

---

## D4 · B-002 entra neste incremento

**Decisão**: consolidar o uso de `switchScope` pela rota de troca de escopo, ou remover o método,
com testes correspondentes.

**Racional**:

`apps/web/lib/auth/session.ts` exporta `switchScope`, mas `PUT /api/session/scope` faz a troca em
linha — revoga a sessão anterior, emite a nova e audita, tudo no próprio handler. O resultado é uma
função de domínio sem chamador e um caminho crítico cuja lógica mora na borda HTTP.

O risco real é a duplicação: duas descrições da mesma regra divergem na primeira alteração que tocar só
uma delas. E este incremento **mexe em sessão** — a fronteira autenticada e a identidade de serviço
passam perto o bastante para que a divergência apareça.

Hoje isso se manifesta como 79% de cobertura em `lib/auth/session.ts`, abaixo dos 90% dos módulos
críticos. O número é sintoma, não a razão.

**Alternativas consideradas**:

- **Adiar de novo.** Rejeitada: a dívida foi aberta na Fase 3 do 1A.1 e o incremento que mexe em sessão
  é o momento natural.
- **Só remover o método.** Aceitável apenas se a troca de escopo continuar existindo em **um** lugar. A
  escolha entre consolidar e remover é da implementação, desde que o resultado não deixe duas cópias.

---

## Q1 a Q5 — resolvidas em 2026-08-27

As cinco questões que este documento abriu foram decididas pelo responsável pelo produto. Ficam
registradas aqui com o essencial; o detalhe está nos ADRs indicados.

### Q1 · Tolerância de relógio e NTP → **ADR-0012**

**±60 segundos**, com **NTP sincronizado como pré-requisito obrigatório de instalação**. A superfície
de saúde detecta e reporta deriva acima do limite como **estado específico de tempo/NTP**, distinto de
falha de certificado.

A distinção é o ponto: com mTLS, relógio adiantado vira "certificado ainda não válido", e o operador
investigaria a PKI enquanto o problema é NTP. Duas causas, duas ações — apresentá-las igual manda a
pessoa para o lugar errado.

### Q2 · Sondagem em falha transitória → **ADR-0012**

**Confirmação imediata**, com a separação que resolve a tensão entre "primeira ocorrência" (FR-043) e
"não alarmar por transitório":

- **bloquear é imediato** — na primeira falha, operações críticas param, porque SR-006 não admite
  janela em que uma operação crítica tenha sucesso sem registro possível;
- **alertar é confirmado** — a sondagem repete em ~2 s, e o alerta sai se a segunda falha confirmar.

O alerta ocorre na primeira ocorrência **confirmada**, em segundos, sem esperar o ciclo seguinte de
30 s.

### Q3 · Limite da fila local do worker → **ADR-0010**

Ao atingir o limite, **falha fechada**: o worker recusa trabalho novo. Limite de **10.000 eventos ou
100 MB**, o que ocorrer primeiro, com **alerta preventivo aos 80%** da capacidade.

**Nunca descartar evento silenciosamente.** Descartar perderia a recusa de identidade forjada durante
uma indisponibilidade — exatamente o cenário que FR-021 existe para cobrir. A falha fechada é coerente
com o resto da plataforma: sem registro, não opera.

### Q4 · Fuso horário → **ADR-0012**

**`organization.timezone`**, obrigatório, formato IANA, padrão inicial `America/Sao_Paulo`,
configurável. A janela 8x5 e os cálculos de disponibilidade usam esse campo.

- Alteração exige `org.update` e é **auditada**.
- Vale **prospectivamente**: métricas históricas não são recalculadas. Recalcular reinterpretaria
  janelas já medidas, e um período dentro da meta poderia sair dela por uma mudança de sede.

### Q5 · Idempotência do reenvio → **ADR-0013**

**`event_id` em UUID v7, gerado pelo worker** no momento em que o evento **ocorre** — não no do envio,
senão cada tentativa produziria um id novo e a deduplicação nunca funcionaria. Único na trilha.

A ingestão responde de forma idempotente: reenvio do mesmo id devolve **`202` com `duplicates`
incrementado**, nunca `409`.

**Correção ao enunciado da decisão**: ela pedia criar `audit-ingest-v2.yaml` com `event_id`
obrigatório, sob a premissa de que o `v1` não o tinha. Ele já tinha, desde a publicação em 26/08 — o
campo estava em `required`, com a deduplicação descrita. O que faltava era o **formato** (`type:
string` genérico) e a resposta ao reenvio.

Com isso, e como **o contrato ainda não tem consumidor** — o worker não foi escrito —, criar um `v2`
para descontinuar um `v1` que ninguém implementou seria cerimônia sobre um vazio. O `v1` foi refinado
para `1.1.0`, de forma aditiva e compatível. A razão está registrada no ADR-0013, junto com quando um
`v2` passará a ser necessário.

---

