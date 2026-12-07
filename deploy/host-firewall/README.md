# Isolamento de rede do worker — política do host

**T187–T189 · ADR-0010** — "Isolamento de rede: o que o Compose entrega e o que não entrega".

## Por que isto existe

A segmentação por redes do Docker Compose separa o **DNS** e deixa a **rota por IP** aberta. Medido em
2026-08-27, com o worker apenas em `netops-edge`:

| Tentativa a partir do worker | Resultado |
|---|---|
| `postgres` / `openbao` por nome DNS | não resolve — isolado |
| `postgres` / `openbao` por **endereço IP** | **conectou** |

`internal: true` na rede de dados **não corrigiu**. A conclusão: o Compose entrega ausência de *nome* e
ausência de *credencial*, não ausência de *rota*. Era a rota que o desenho prometia eliminar.

## Onde a política é ancorada, e por quê

Na chain **`DOCKER-USER`**. Não é detalhe de implementação — é o que faz a política valer.

O diagnóstico da VM homologada, feito em 2026-08-27 depois de instalar o Docker Engine, mostrou:

```
chain FORWARD {
    type filter hook forward priority filter; policy drop;
    jump DOCKER-USER        <- consultada PRIMEIRO
    jump DOCKER-FORWARD
}
chain DOCKER-USER { }       <- vazia, reservada ao operador
```

O desenho original criava uma chain própria com **a mesma prioridade** (`hook forward priority filter`).
Duas chains no mesmo hook e prioridade têm **ordem de avaliação indefinida**: a política poderia rodar
antes ou depois das regras do Docker. "Às vezes bloqueia" é o pior desfecho para uma garantia de
isolamento — passa nos testes o bastante para ser aprovada e falha o bastante para não servir.

`DOCKER-USER` é consultada antes de qualquer chain de encaminhamento do Docker e é mantida vazia
exatamente para receber regras do operador.

**A interface é o `iptables`, não o `nft`.** A tabela `ip filter` é marcada pelo kernel como
`managed by iptables-nft, do not touch!`, e escrever nela com `nft` contraria um aviso explícito. No
Ubuntu 26.04 o `iptables` já é o wrapper `nf_tables` — as regras terminam em nftables de qualquer
forma, apenas por uma porta que o Docker reconhece.

## O que a política faz

Ela vive em **duas chains**, e a segunda entrou em 2026-08-30 (T334) por uma razão que vale ler antes
de mexer aqui.

### `DOCKER-USER` — o que o host ROTEIA

1. **Preserva** `established,related` — cortar conexão em curso não isola nada, só quebra o que já foi
   autorizado. E preserva também o **retorno** (`-o netops-edge0`): sem ele, a resposta de um destino
   autorizado volta por outra interface, não casa com nenhuma regra, e o Docker a descarta. O sintoma
   é tempo limite em toda verificação — saída autorizada, volta silenciosamente perdida.
2. **Nega** todo tráfego da bridge do worker para as sub-redes de dados — banco e cofre, **inclusive
   por IP**. Vem antes de qualquer permissão: bloqueio depois de um `accept` genérico é decoração.
3. **Permite** DNS **apenas para os resolvedores declarados** na allowlist. Até T334 a porta 53 era
   liberada para qualquer destino — um canal de saída para qualquer host que atendesse em 53, que é o
   túnel mais antigo que existe. O resolver embutido do Docker (`127.0.0.11`) é local ao namespace e
   nem atravessa esta chain, então restringir aqui não quebra o nome dos serviços do Compose.
4. **Permite** `worker → web:3443` e `web → worker:8443` — as duas fronteiras internas — e **nega**
   todo o resto dentro da bridge.
5. **Permite** os destinos de conector que a allowlist administrativa nomeia, e **nega** qualquer
   outro egress.

### `INPUT` — o próprio host, que o FORWARD nunca vê

`DOCKER-USER` é consultada no FORWARD, e FORWARD só vê o que o host **roteia**. Tráfego de contêiner
para um endereço **do próprio host** não é roteado: é INPUT.

De 2026-08-27 a 2026-08-30 isso significou que a regra `sem-egress` prometia "nenhuma saída" e o
worker alcançava **qualquer serviço escutando no host** — o SSH inclusive, medido em
`172.31.241.1:22` e `10.0.2.10:22`. A promessa e o mecanismo não batiam, e o texto era a parte
errada.

Agora o INPUT recebe as mesmas três decisões: deixar voltar o que já foi autorizado, permitir só o
que a allowlist nomeia, recusar o resto.

### A allowlist administrativa

`connector-allowlist.conf`, estática, do host, em `dns <ip>` e `destino <cidr> <porta>`. Ela é
**estática de propósito**: uma allowlist que a aplicação pudesse alterar em tempo de execução
transformaria um registro de conector — ato de tenant — em abertura de firewall do host, e o cliente
escolheria para onde a plataforma pode falar.

**Falha fechada**: ausente ou vazia autoriza zero destinos. **Curinga é recusado**, não ignorado:
`0.0.0.0/0` numa allowlist é a allowlist dizendo que não é uma, e a aplicação inteira para.

Ela **não substitui** `CONNECTOR_ALLOWLIST` da aplicação, e vice-versa: aquela decide se o segredo é
resolvido, esta decide se o pacote sai. Nenhuma cobre a outra.

### Como as regras casam

Pela **interface da bridge** (`netops-edge0`, `netops-data0`) e pela **sub-rede** — ambas fixadas no
`docker-compose.yml`. **Nunca por IP de contêiner**: esse muda a cada recriação, e regra que depende
dele falha aberta sem avisar.

## Convivência com o que já existe no host

Cada regra carrega `-m comment --comment "netops-isolation:<nome>"`. É o que permite:

- **aplicar duas vezes sem duplicar** (`iptables -C` antes de cada `-I`);
- **limpar duas vezes sem falhar**;
- **remover só o que este projeto criou** — regra de outro projeto na mesma `DOCKER-USER` sobrevive
  intacta. Esvaziar a chain seria destruir configuração alheia por conveniência;
- **reverter** uma aplicação que falhou no meio, removendo apenas o que ela chegou a inserir.

**Nunca há `flush`** — nem `nft flush ruleset`, nem `iptables -F` — e nenhuma chain gerenciada pelo
Docker é alterada além de inserir e remover regras identificáveis na `DOCKER-USER`.

## Uso

```bash
sudo ./apply.sh           # valida a sintaxe, carrega e confere o que ficou carregado
sudo ./apply.sh verify    # apenas confere
sudo ./apply.sh remove    # remove a tabela (manutenção)
./tests/test_isolation.sh # prova o bloqueio por nome E por IP, com os serviços de pé
```

**Falha fechada**: `apply.sh` sai diferente de zero se a política não puder ser aplicada ou validada, e
a instalação **não deve subir** nesse caso. Subir sem ela devolve em silêncio a rota que ela fecha.

O worker **não recebe `NET_ADMIN`**, roda como usuário **não-root** (uid 10001) com `cap_drop: [ALL]` e
`no-new-privileges`, e portanto **não pode alterar a política que o contém**. Um processo que reescreve
a regra que o limita não está limitado.

## Bridge `netops-data0` (B-019 / T760–T761) — aplicada

A partir de 2026-11-29 a política também cobre `INPUT -i netops-data0` (established + reject).
Contêiner→contêiner na data (web→postgres/OpenBao) **não** passa por INPUT do host; só tráfego
cujo destino é o gateway do host (ex.: SSH). Casos em `tests/test_isolation.sh` (T761/T763).

## Ambientes homologados

| Ambiente | Situação | O que vale |
|---|---|---|
| **Linux com nftables** | **Homologado** | Alvo do MVP on-premises. A garantia de isolamento por IP vale aqui, e é provada por `tests/test_isolation.sh`. |
| **Docker Desktop** (macOS/Windows) | **Não homologado** | Apenas desenvolvimento. **Sem garantia de isolamento por IP** — falhou o teste. |
| **OrbStack** | **Não homologado** | Apenas desenvolvimento. Mesma limitação, até que passe no teste por IP. |

"Não homologado" não quer dizer inutilizável: quer dizer que **esta** garantia não vale ali. Quem
desenvolve nesses ambientes não deve concluir, do teste por nome passando, que o isolamento está de pé —
foi exatamente esse o erro que originou T187.

A suíte `worker-network-isolation.spec.ts` **pula** os casos em ambiente não homologado e **registra o
motivo em aviso**. Um `skip` silencioso deixaria a suíte verde sem ninguém saber que a garantia central
não foi exercitada.
