# ADR-0010 — Worker Python isolado como segundo runtime

**Status**: Aceita · **Data**: 2026-08-27 · **Escopo**: Incremento 1A.2
**Origem**: decisão D1 do `research.md` do 1A.2, aprovada pelo responsável pelo produto em 2026-08-27

## Contexto

O ADR-0002 previu dois runtimes desde o início, mas o 1A.1 entregou apenas um: a divisão em 1A.1 e
1A.2 (ADR-0005 rev.4) tirou o worker do primeiro incremento por não haver o que colocar nele. A
plataforma hoje são três serviços — aplicação, banco e cofre — com um runtime só.

Este incremento traz o worker de volta, e agora há três razões que o exigem ao mesmo tempo:

1. **FR-019 e FR-020** — a ingestão de auditoria originada fora da aplicação não tem de onde vir sem
   um processo que a origine.
2. **FR-032 a FR-035** — a fronteira autenticada e o preflight são, por definição, entre dois
   processos. Não existe mTLS de um processo consigo mesmo.
3. **O produto precisa de Nornir e NAPALM.** São as bibliotecas de referência para automação
   multivendor, e ambas são Python. Não há equivalente em TypeScript com a mesma cobertura de
   fabricantes.

A terceira razão é a que torna o segundo runtime inevitável; as duas primeiras são as que definem
*quando*.

## Opções consideradas

1. **Manter tudo em TypeScript**, adiando o segundo runtime e fazendo ponte para Nornir/NAPALM depois.
2. **Worker como processo dentro do contêiner da aplicação** — dois processos, um contêiner.
3. **Adiar o worker para o Incremento 2**, quando a execução contra equipamento existir.
4. **Worker Python isolado, em contêiner próprio**, nascendo sem execução contra equipamento.

## Decisão

Adotar a opção 4: **worker Python 3.12 isolado, em contêiner próprio**, como base para Nornir/NAPALM e
integrações NetOps futuras. A fronteira com a aplicação usa contratos versionados, mTLS, identidade de
serviço e mínimo privilégio.

O worker nasce fazendo **duas coisas**, ambas verificáveis sem tocar em equipamento de rede:

- validar a cadeia mTLS e a claim interna assinada que a aplicação apresenta, antes de qualquer
  trabalho (FR-033);
- emitir evento de auditoria pela ingestão, retendo e reenviando quando ela estiver fora (FR-019,
  FR-021).

Eram três na redação original: o preflight era a terceira. A revisão de isolamento de 2026-08-27
(abaixo) o moveu para a aplicação.

**O que ele NÃO faz neste incremento**: nada contra equipamento de rede, nenhuma leitura de valor de
segredo, nenhum acesso ao banco.

### Onde a identidade de serviço é verificada

Decidido pelo responsável pelo produto em 2026-08-27, ao resolver a contradição C1 apontada pela
análise: a primeira redação deste ADR punha o worker conferindo `service_identity`, que vive no
PostgreSQL. Isso colidia frontalmente com FR-019 — o worker **não acessa o banco**. Uma das duas coisas
tinha de ceder, e não pode ser o isolamento: é ele que garante que a única forma de um evento do worker
chegar à trilha seja a ingestão verificada.

A divisão fica assim:

| Parte | Responsabilidade |
|---|---|
| **Aplicação** | Verifica a identidade de serviço **no PostgreSQL**: `subject_dn`, `fingerprint_sha256`, `status` e `authorized_actions`. É a única que lê `service_identity`. |
| **Worker** | Valida **apenas** a cadeia mTLS, e aceita requisição exclusivamente da aplicação autenticada. Não conhece a tabela, não conhece organização, não deduz permissão. |

A aplicação encaminha ao worker uma **claim interna assinada e de curta duração**, contendo a
identidade já validada, as ações permitidas, o `correlation_id` e o escopo **quando verificável**. O
worker valida **assinatura, expiração e audiência** da claim antes de trabalhar.

**O worker nunca confia em `org_id` ou permissão que chegue solta no corpo da requisição.** Esta é a
regra que a divisão existe para tornar verdadeira: um corpo pode alegar qualquer coisa, e a claim
assinada é a única fonte de escopo e autorização do lado do worker. Aceitar o corpo transformaria a
fronteira autenticada em fronteira decorativa — e é exatamente o modo de falha que FR-020 e SR-005
proíbem, com a ingestão gravando no escopo *alegado* em vez do verificado.

**Consequência para a ingestão**: no sentido worker → aplicação, a verificação acontece de novo, do
lado da aplicação, contra a tabela. A claim serve à ida; a volta é verificada na origem do dado. Não é
redundância inútil — são dois sentidos, com confianças diferentes.

**Chave de assinatura da claim**: vive no cofre, com rotação, como todo segredo (SR-008). Não é lida
pela aplicação para inspeção — é usada para assinar e verificar, e trocá-la é rotação.

### Ciclo de vida

- **Partida**: o worker sobe depois do cofre e da aplicação, e só se declara pronto quando a
  autoridade certificadora interna está montada e o certificado de serviço é válido. Um worker pronto
  sem certificado aceitaria a primeira conexão e a recusaria — pior que não estar pronto.
- **Prontidão**: `GET /v1/health` sob mTLS. Uma sonda que não exigisse certificado seria superfície não
  autenticada num serviço cuja razão de existir é ser autenticado.
- **Queda no meio de um preflight**: o preflight é idempotente e sem efeito — não escreve, não abre
  conexão, não consome. A aplicação trata a queda como `cofre indisponível` ou `worker indisponível`,
  distinto de `política negou` (FR-035 exige a distinção).
- **Encerramento**: drena a fila local antes de sair. Se não conseguir drenar, os eventos persistem em
  disco e são reenviados na próxima partida — a fila é durável, não em memória.

### Escalabilidade

**Um worker por instalação** neste incremento. A escala do piloto — até 10 organizações, uso
administrativo — não justifica mais, e vários workers trariam duas perguntas que ainda não precisam de
resposta: como a identidade os distingue, e como a fila local se comporta quando o trabalho pode cair
em qualquer um deles.

O desenho **não impede** vários depois: a identidade de serviço é por certificado, então cada instância
pode ter a sua, e a deduplicação por `event_id` (ADR-0013) já torna o reenvio seguro
independentemente de qual instância o originou.

### Isolamento

- **Contêiner próprio**, com sistema de arquivos e rede próprios. Dois processos no mesmo contêiner
  compartilhariam ambos, e o mTLS entre eles seria cerimônia sem isolamento.
- **Sem acesso ao banco** (FR-019). Todo estado do worker é local ou vem da aplicação pela fronteira,
  em claim assinada. Isso é o que permite que a única forma de um evento do worker chegar à trilha seja
  a ingestão verificada — não há atalho. Inclui `service_identity`: quem a consulta é a aplicação.
- **Sem cofre** (revisão de 2026-08-27, abaixo): o worker não alcança o OpenBao pela rede e não recebe
  token, endereço nem variável de ambiente dele.
- **Rede interna**: o worker não é exposto ao operador. Só a aplicação o alcança, e a **saída** do
  worker alcança apenas a aplicação em `web:3443`.

### Revisão de 2026-08-27 — o worker perde o acesso ao cofre

Decidida pelo responsável pelo produto ao revisar a Subfase 1.1, e **mais estrita** que a redação
original deste ADR, que dava ao worker um token de mínimo privilégio no OpenBao.

O que passa a valer:

| Item | Regra |
|---|---|
| Rede do worker | **Saída apenas para a aplicação em `web:3443`**, por mTLS. O OpenBao não é alcançável. |
| Dependência de partida | O worker **não** declara `depends_on: openbao`. |
| Credenciais do cofre | Nenhuma: nem token, nem `BAO_ADDR`, nem variável de ambiente, nem arquivo montado. |
| Certificados | Emitidos pela PKI **antes** do `docker compose up`, montados em **somente leitura** na aplicação e no worker. Nenhum contêiner emite a própria identidade. |
| Imagem | Construída de `deploy/compose/worker.Dockerfile`, **versionado**, como o `web.Dockerfile` do 1A.1. |

**Por que é melhor que o desenho anterior**: a política `netops-worker.hcl` garantiria que o worker
*não lê valor de segredo* porque o cofre recusaria. Isso é uma garantia por configuração — depende de
a política estar certa, continuar certa, e ninguém a afrouxar numa madrugada de incidente. Sem rota de
rede até o cofre, a mesma garantia passa a valer por **construção**: não há o que afrouxar. É o mesmo
raciocínio que já sustenta a ausência de acesso ao banco (FR-019), aplicado ao segundo caminho pelo
qual o worker poderia tocar em segredo.

> **Correção de 2026-08-27, depois de medir.** O parágrafo acima descreve a intenção, e a primeira
> implementação **não a entregou**: a segmentação por redes do Compose é defesa **parcial**. Ver
> "Isolamento de rede: o que o Compose entrega e o que não entrega", abaixo. A intenção continua sendo
> essa; o que mudou é **onde** ela se realiza — na política de firewall do host, não no Compose.

O custo é real e vale nomear: **o preflight não pode mais consultar o cofre a partir do worker**. A
verificação de existência e de política tem de acontecer do lado da aplicação, como já acontece com
`service_identity`.

### Isolamento de rede: o que o Compose entrega e o que não entrega

Registrado em 2026-08-27, depois de a validação da Subfase 1.1 medir o que a seção anterior afirmava.

**O que foi medido**, com os quatro serviços de pé e o worker apenas em `netops-edge`:

| Tentativa a partir do worker | Resultado |
|---|---|
| `postgres` / `openbao` por **nome DNS** | não resolve — isolado |
| `web:3443` | alcança |
| `postgres` por **endereço IP** | **CONECTOU** |
| `openbao` por **endereço IP** | **CONECTOU** |

Marcar `netops-data` como `internal: true` **não corrigiu**.

**A conclusão, sem eufemismo**: a segmentação por redes do Compose entrega ausência de **nome** e
ausência de **credencial**. Ela **não** entrega ausência de **rota** — e era a rota que este ADR
prometia ter eliminado. As outras barreiras continuam de pé (sem `BAO_TOKEN` não há autenticação, sem
`DATABASE_URL` não há conexão útil), mas são exatamente do tipo que o texto dizia ter superado. Uma
garantia descrita como mais forte do que é vale menos que uma garantia modesta e verdadeira, porque
quem lê para de procurar.

**Decisão do responsável pelo produto**, tomada ao receber a medição:

1. **A garantia de isolamento tem de ser real** — não ausência de DNS, de credencial ou de token.
2. Para o **MVP on-premises em Docker Compose**, ela vem de uma **política de firewall no host Linux**
   (nftables ou iptables) que **nega egress** do worker para PostgreSQL e OpenBao **inclusive por IP**,
   e permite **apenas** DNS estritamente necessário e HTTPS para `web:3443` na rede interna.
3. A regra casa pela **identidade de rede Docker** do worker — **nunca por IP estático** de contêiner —
   e **sobrevive a recriações** do contêiner e a reinícios do host.
4. O worker **não recebe `NET_ADMIN`**, **não roda como root** e **não pode alterar a própria
   política**. Um processo que pode reescrever a regra que o contém não está contido.
5. **Falha fechada**: se a política não puder ser aplicada, a instalação não sobe. Subir sem ela
   devolveria em silêncio a rota que ela existe para fechar.

**Ambientes homologados para esta garantia**:

| Ambiente | Situação |
|---|---|
| Linux com nftables ou iptables | **Homologado** — alvo do MVP on-premises |
| **Docker Desktop** (macOS/Windows) | **NÃO homologado** — falhou no teste por IP; serve a desenvolvimento |
| **OrbStack** | **NÃO homologado** — mesmo motivo, até que passe no teste por IP |

Não homologado não significa inutilizável: significa que **esta** garantia não vale ali, e que quem
desenvolve nesses ambientes não deve concluir, do teste por nome passando, que o isolamento está de pé.

Tarefas: **T187** (política), **T188** (teste de aceitação por DNS **e por IP**), **T189**
(documentação e matriz de ambientes). As três **bloqueiam a conclusão da Subfase 1.1**.

#### Medição no ambiente homologado — o que realmente bloqueia o quê

Executado em 2026-08-27 na VM homologada (Ubuntu 26.04, Docker Engine 29.7.2), e o resultado **corrige
a premissa que originou B-009**. Registrado com precisão porque a versão imprecisa desta seção seria
mais perigosa que a ausência dela.

**Sem nenhuma política nossa aplicada**, de dentro do worker:

| Destino | Resultado |
|---|---|
| `postgres` / `openbao` por nome DNS | bloqueado (redes separadas, sem resolução) |
| `postgres` / `openbao` **por endereço IP** | **bloqueado** |

A causa é do próprio Docker Engine, numa tabela criada com as redes:

```
table ip raw {
  chain PREROUTING {            type filter hook prerouting priority raw
    ip daddr <ip-do-postgres> iifname != "netops-data0" counter drop
    ip daddr <ip-do-openbao>  iifname != "netops-data0" counter drop
  }
}
```

O hook `raw prerouting` roda **antes** de `forward`. Os contadores dessas regras subiram a cada
tentativa; os das nossas regras em `DOCKER-USER` permaneceram em **zero**.

**Portanto, e sem meias palavras**: no Linux com Docker Engine, **quem bloqueia worker → PostgreSQL e
worker → OpenBao é o isolamento entre bridges do próprio Docker**, não a política da Renove. A regra
`netops-isolation:nega-dados` está correta, na ordem certa, e é **inalcançável** para esse tráfego.

**O que a política da Renove faz, e é verificado**: ela é a **segunda linha de defesa** para banco e
cofre, e a **responsável pelo bloqueio de egress externo** do worker. Medido no mesmo ambiente:

```
worker -> 8.8.8.8:443   OSError em 0.00s (ICMP admin-prohibited)
regra netops-isolation:sem-egress   1 pacote, 60 bytes
```

Rejeição imediata, não timeout: é a nossa regra decidindo, e o contador prova.

**Por que ela é mantida** (decisão do responsável pelo produto, 2026-08-27 — defesa em profundidade):

- o isolamento entre bridges é **comportamento padrão de uma versão** do Docker, não contrato. Pode
  mudar entre versões, ou ser afetado por `--opt com.docker.network.bridge.enable_ip_masquerade` e
  afins. Uma garantia de segurança apoiada só nisso está apoiada em algo que ninguém nos prometeu;
- o **egress externo** não é coberto por ele, e é coberto por nós;
- no Docker Desktop (macOS), onde o furo foi encontrado originalmente, esse isolamento **não existe** —
  e o desenho precisa valer nos dois lugares.

**O que este ADR NÃO afirma**: que a política da Renove é a única garantia de bloqueio para banco e
cofre. Ela não é, e escrever o contrário faria alguém confiar na peça errada quando estivesse
diagnosticando uma falha.

#### `br_netfilter`: sem ele, a fronteira worker → web não é filtrada

Segundo achado da mesma medição, e mais grave que o primeiro porque contradizia uma afirmação nossa:

```
worker -> web:3000   CONECTOU        <- a política promete APENAS 3443
worker -> web:3443   ConnectionRefused
worker -> web:8080   ConnectionRefused
```

Tráfego **dentro da mesma bridge** é comutado em camada 2 e **não atravessa o netfilter** enquanto
`br_netfilter` não estiver carregado. A regra `permite-web` era **inócua** — o tráfego passaria de
qualquer forma, em qualquer porta —, e a documentação afirmava um limite que não existia.

**Decisão do responsável pelo produto (2026-08-27)**: habilitar `br_netfilter` e
`net.bridge.bridge-nf-call-iptables=1` de forma **persistente** no host homologado
(`/etc/modules-load.d/` e `/etc/sysctl.d/`), e acrescentar a regra **`nega-intra`**, que recusa todo
tráfego `netops-edge0 → netops-edge0` fora da porta da fronteira.

**O efeito colateral é do host inteiro e precisa estar escrito**: com `bridge-nf-call-iptables=1`,
**todas** as bridges da máquina passam a ter seu tráfego filtrado pelo netfilter — inclusive as de
outros projetos que rodem ali. Num host de validação isso é aceitável e é o que torna a fronteira
verificável; num host compartilhado, é mudança de comportamento que quem o administra precisa conhecer
antes, e não descobrir depois.

`netops-isolation.sh` **recusa aplicar** se o módulo não estiver ativo. Uma política que silenciosamente
não filtra é pior que política nenhuma: quem lê a chain conclui que está protegido.

#### Ponto de ancoragem: `DOCKER-USER`, e não uma chain concorrente

Decidido em 2026-08-27, a partir do diagnóstico feito na VM homologada **depois** de instalar o Docker
Engine — não antes, e é essa a ordem que torna a decisão defensável.

O que o daemon cria ao subir, em `ip filter`:

```
chain FORWARD {
    type filter hook forward priority filter; policy drop;
    jump DOCKER-USER        <- consultada PRIMEIRO
    jump DOCKER-FORWARD
}
chain DOCKER-USER { }       <- vazia, reservada ao operador
```

**O desenho original não funcionaria de forma confiável.** `netops-worker.nft` declarava uma chain
própria com `type filter hook forward priority filter` — a **mesma prioridade** da chain do Docker.
Duas chains no mesmo hook e mesma prioridade têm **ordem de avaliação indefinida entre si**. A política
poderia ser avaliada antes ou depois das regras de bridge do Docker, e "às vezes bloqueia" é o pior
resultado possível para uma garantia de isolamento: passa nos testes o suficiente para ser aprovada e
falha o suficiente para não servir.

**Decisão**: ancorar as regras em **`DOCKER-USER`**, que o Docker consulta antes de qualquer chain de
encaminhamento própria e mantém vazia justamente para isso.

**`iptables-nft` é a interface de gestão; o backend continua sendo nftables.** Confirmado pelo
responsável pelo produto em 2026-08-27, e vale escrever sem ambiguidade porque a leitura apressada
sugere um retrocesso que não existe:

| Camada | O que é |
|---|---|
| **Interface de gestão** | `iptables` (`v1.8.11 (nf_tables)`) — a porta que o Docker reconhece e documenta para `DOCKER-USER` |
| **Backend** | **nftables** — as regras vivem em `ip filter`, visíveis em `nft list ruleset` |

`ip filter` é marcada pelo kernel como `managed by iptables-nft, do not touch!`: escrever nela com `nft`
diretamente contraria um aviso explícito e disputa a gestão com o Docker. Trocamos a elegância de um
arquivo `.nft` declarativo por regras inseridas com `iptables -I DOCKER-USER`, e a troca vale — a
alternativa era um arquivo bonito cuja ordem de avaliação ninguém garante. **A prioridade é isolamento
verificável e ordem de avaliação garantida**, não pureza de ferramenta.

O arquivo `netops-worker.nft` foi **removido**; a política passa a viver em `netops-isolation.sh`.

**Identificação e limpeza seletiva**: cada regra carrega
`-m comment --comment "netops-isolation:<nome>"`. O comentário é o que torna possível remover **apenas
o que este projeto criou**, numa VM que pode ter regras de outros projetos na mesma chain. Limpeza que
esvazia `DOCKER-USER` inteira seria destruir configuração alheia por conveniência.

**Propriedades exigidas da implementação** (T187, verificadas por T188):

| Propriedade | Como |
|---|---|
| Idempotência na aplicação | `iptables -C` antes de cada `-I`; aplicar duas vezes não duplica |
| Idempotência na limpeza | remoção por comentário em laço; limpar duas vezes não falha |
| Rollback | falha parcial reverte **as regras que este script inseriu**, e só elas |
| Preservação de terceiros | regras sem o comentário `netops-isolation:` nunca são tocadas |
| Estabelecido/relacionado | `ct state established,related accept` antes das negações |
| Sem `flush` | nenhum `nft flush`, nenhum `iptables -F`, em nenhuma circunstância |

A chain `inet netops_host` (firewall de borda, opcional) continua separada e não é afetada.

#### O ambiente de validação faz parte da garantia

Acrescentado em 2026-08-27, depois de T187–T190 serem implementadas. A política **carrega, valida e
falha fechada** em Linux — verificado. O **bloqueio efetivo por IP não foi**, porque a máquina de
desenvolvimento é macOS/Docker Desktop, justamente o ambiente que esta seção declara não homologado.

Isso não é detalhe de execução: **uma garantia que nunca roda no ambiente onde ela vale é uma
afirmação**. O erro que originou este ADR foi exatamente concluir, de um teste que passou, algo que ele
não provava. Repetir o padrão — desta vez concluindo de um teste que sequer rodou — seria pior, porque
agora sabemos.

Decisão: **provisionar um ambiente Linux homologado dedicado** (T191), com **roteiro de ponta a ponta e
limpeza garantida mesmo em falha** (T192). O gate de CI fica **desenhado e não implementado** (T193),
porque não há repositório remoto configurado; a implementação acompanha T107. **T188 só é aceita quando
os cinco casos passarem nesse ambiente.**

A limpeza (`trap` no roteiro) não é cortesia: regra de firewall órfã num host de validação vira regra
órfã num host de produção assim que alguém copiar o procedimento.

**Ambiente escolhido em 2026-08-27**: **VM Linux controlada pela Renove**, já existente, com Debian 12
ou Ubuntu 22.04+, Docker Engine nativo e nftables. A VPS dedicada chegou a ser aprovada e foi dispensada
ao se confirmar que a organização já tinha a máquina: provisionar infraestrutura nova para uma
capacidade existente é custo recorrente sem contrapartida.

Os requisitos **não mudaram** com a troca — 2 vCPU, 4 GB RAM, 20–40 GB de disco, Compose v2 e `sudo` sem
TTY. O que muda é apenas quem opera o host, e isso tem consequência: **numa máquina que já é de alguém,
a validação convive com o que já roda ali**. O roteiro por isso limpa o que cria, e limpa **só** o que
cria.

Três consequências que precisam estar escritas antes da primeira execução:

- **O host tem firewall próprio**, e a tabela `inet netops_isolation` passa a conviver com ele e com as
  regras que o Docker mantém. Convivência não é automática: duas políticas com hook no mesmo ponto se
  somam de formas que ninguém previu quando escreveu só uma delas.
- **A limpeza remove apenas a tabela do projeto.** `nft flush ruleset` numa VM da organização derrubaria
  o firewall de quem a administra — e, com ele, o acesso.
- **Runner self-hosted executa código do repositório.** Enquanto for privado e sem colaborador externo,
  o risco é o de qualquer máquina de build; ao aceitar contribuição de fora, um runner persistente vira
  alvo. A decisão de ligá-lo ao CI é separada da de usar a VM para validar.

### O preflight sai do worker

Decidido junto com a restrição acima. A verificação de existência de referência e de autorização de
política passa a acontecer **na aplicação**, que já tem cliente de cofre sem caminho de leitura desde o
1A.1 (`lib/vault/client.ts`). O worker não participa do preflight neste incremento.

As duas alternativas foram consideradas e rejeitadas:

- **A aplicação verifica e manda o veredito na claim** — o worker viraria repetidor de um resultado que
  já veio pronto, e a rota até ele acrescentaria uma chamada de rede e um modo de falha sem acrescentar
  garantia.
- **O worker consulta o cofre por procuração, chamando a aplicação em `web:3443`** — exigiria uma rota
  interna nova, com contrato, célula na matriz de permissão e tarefas próprias, para chegar exatamente
  ao mesmo desfecho que a aplicação calcula sozinha.

Efeitos, todos registrados em `tasks.md`: **T123, T124 e T137 são retiradas** — identificadores
ocupados, nunca reusados; T134 migra para os testes da aplicação; T140 resolve o preflight localmente e
deixa de depender do worker; T133 exercita a aplicação; T136 passa a atender saúde e capacidades; T130
troca "não expõe leitura" por "não alcança o cofre". O piso de cobertura do worker perde o módulo
`preflight`, que deixa de existir: passa a `apps/worker/{identity,ingest}`.

**O que o worker perde e o que a plataforma ganha**: o worker fica com menos razão de existir *neste*
incremento — mas a razão dele nunca foi o preflight, e sim ser o lugar onde Nornir/NAPALM entram no
Incremento 2. A fronteira autenticada continua nascendo antes deles, que é o que este ADR queria
garantir. Em troca, o caminho worker→segredo deixa de existir como possibilidade física.

**Versionamento: nasce `probe-v2.yaml`.** Decidido pelo responsável pelo produto em 2026-08-27, contra
a proposta inicial de refinar a v1 para `1.2.0`. Remover `/v1/preflight` é mudança **incompatível**, e o
Princípio IV exige `/v2` — a ausência de consumidor explica por que a quebra é barata, não por que ela
deixa de ser quebra. O precedente do ADR-0013 (refinar sem `v2`) vale para mudança **aditiva**, e não se
estende a esta.

| Documento | Estado |
|---|---|
| `contracts/probe-v1.yaml` (1.1.0) | **Preservado inalterado**, como contrato **legado e depreciado**. Não recebe consumidor novo, e nenhuma implementação do 1A.2 o usa. |
| `contracts/probe-v2.yaml` (2.0.0) | **Contrato vigente do 1A.2**: sem preflight, com `/v2/capabilities` e `/healthz`, e o isolamento do worker declarado nas invariantes. |

**A v1 não será removida por efeito colateral deste incremento.** Sua remoção do repositório é decisão
**futura e explícita de depreciação**, tomada quando não houver mais razão para consultá-la. Apagar
agora o documento que descreve o que a plataforma prometeu antes economizaria um arquivo e custaria o
registro de por que a promessa mudou.

## Trade-offs e impacto

**Segurança**: positivo e negativo, e vale nomear os dois. Positivo — a fronteira autenticada nasce
antes de haver o que executar, então o primeiro teste dela não é também o primeiro comando enviado a
um switch de cliente. Negativo — a superfície de ataque cresce: um processo a mais, uma PKI a manter,
certificados que expiram. O ADR-0004 já tratava da autenticação; este acrescenta que **certificado
prestes a expirar alerta antes de falhar** (FR-034: 30 dias, crítico a 7).

**Desempenho**: o preflight passa a ser uma chamada de rede em vez de uma chamada local. Dentro do
orçamento de FR-038 (p95 ≤ 500 ms na API interna), e a exclusão de dependência indisponível na medição
existe justamente porque um cofre fora do ar não deve contar como lentidão da API.

**Escalabilidade**: um worker é gargalo se o volume crescer. Não é o caso do piloto, e o desenho não
fecha a porta.

**Operação**: mais um contêiner para subir, monitorar e atualizar; mais um runtime para manter
(Python além de Node). Em troca, o painel de saúde passa a mostrar o worker (FR-039), e a fronteira
tem estado próprio em vez de ser invisível.

## Consequências

- `apps/worker/` nasce como pacote Python independente, com `pyproject.toml` e testes próprios — não é
  subpasta da aplicação nem compartilha `node_modules`.
- O CI ganha um passo: `pytest apps/worker`. O piso de cobertura de 90% dos módulos críticos passa a
  incluir `apps/worker/{identity,ingest}` — um worker mal coberto é onde a fronteira falharia sem
  ninguém ver. (`preflight` constava aqui na redação original e deixou de ser módulo do worker.)
- `deploy/compose/pki/` passa a existir, com emissão e rotação da autoridade interna, **executada antes
  do `docker compose up`**; os certificados são montados em **somente leitura** nos dois serviços.
- `deploy/compose/worker.Dockerfile` passa a existir, versionado no repositório como o `web.Dockerfile`
  do 1A.1. Sem ele, o serviço `worker` do compose não teria de onde ser construído. O contêiner roda
  como **usuário não-root**, sem `NET_ADMIN` e sem capacidade de alterar a política que o contém.
- `deploy/host-firewall/` passa a existir: política de egress do worker, script de aplicação idempotente
  e teste de aceitação que tenta **por nome e por IP**. A instalação **falha fechada** se a política não
  puder ser aplicada. Nenhum
  certificado ou chave é versionado: o caminho entra no `.gitignore` e na exclusão do `.gitleaks.toml`
  **por caminho de artefato**, nunca por padrão de segredo — enfraquecer a varredura para sempre em
  troca de conveniência agora é troca ruim.
- A emissão de certificado **não basta**: cada identidade precisa ser **registrada** em
  `service_identity` para que a fronteira a reconheça. Isso é ato administrativo, sob papel dono, por
  script versionado (registrar, revogar, listar) — fora da interface da aplicação, como o
  provisionamento de organização do 1A.1. Sem ele, a fronteira recusa tudo, corretamente e sem que
  ninguém entenda por quê.
- O worker ganha um módulo de **validação de claim** (assinatura, expiração, audiência) em vez de um
  módulo de consulta de identidade. A ausência de acesso ao banco é testável por ausência, como a
  ausência de leitura de segredo.
- A instalação passa a exigir **NTP sincronizado** (ADR-0012, decisão Q1): com mTLS, deriva de relógio
  vira falha de certificado, e a causa fica escondida.
- Nornir e NAPALM **não** entram aqui. A escolha de Python é o que os torna possíveis depois sem
  reescrita; trazê-los agora traria execução contra equipamento, que é do Incremento 2.
