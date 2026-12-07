# ADR-0018 — Egress do worker sob allowlist do host, e a política em `INPUT`

- **Status**: aceita
- **Data**: 2026-08-31
- **Decisores**: responsável pelo produto
- **Contexto de origem**: B-018, convergência do Incremento 1B (T334)
- **Substitui parcialmente**: ADR-0010 (isolamento do worker) — não a revoga, a estreita

## Contexto

O Incremento 1B faz o worker alcançar o Nautobot e o Oxidized **do cliente**. A política de
isolamento do 1A.2 negava **todo** egress da bridge de borda, e teria bloqueado o incremento inteiro.

Isso não apareceu antes porque a chain `DOCKER-USER` estava **vazia** na VM de validação: a
verificação de conector passava com a política desligada. Uma validação que roda sem a política prova
o produto num ambiente que não é o de produção e chama isso de aprovado.

Ao instrumentar a política, uma segunda coisa apareceu — e é a mais séria das duas.

### O que estava aberto desde 2026-08-27

`DOCKER-USER` é consultada no **FORWARD**, e FORWARD só vê o que o host **roteia**. Tráfego de
contêiner para um endereço **do próprio host** não é roteado: é **INPUT**.

A regra `sem-egress` prometia "nenhuma saída" e o worker alcançava **qualquer serviço escutando no
host**. Medido em `172.31.241.1:22` e `10.0.2.10:22` — ambos `CONECTOU`, o SSH da máquina de
validação.

A promessa e o mecanismo não batiam. O texto era a parte errada.

## Decisão

**1. Allowlist estática e administrativa de egress**, em `deploy/host-firewall/connector-allowlist.conf`:

```
dns     <ip>            resolvedor que o worker pode consultar
destino <cidr> <porta>  destino de conector autorizado
```

O worker passa a alcançar **exatamente**: `web:3443`, os resolvedores declarados, e os destinos
declarados. Todo o resto é negado.

**Estática de propósito.** Uma allowlist que a aplicação pudesse alterar em tempo de execução
transformaria um registro de conector — ato de tenant — em abertura de firewall do host, e o cliente
escolheria para onde a plataforma pode falar.

**Falha fechada**: ausente ou vazia autoriza zero destinos. **Curinga é recusado**, não ignorado:
`0.0.0.0/0` numa allowlist é a allowlist dizendo que não é uma, e a aplicação inteira para.

**2. A política passa a viver também em `INPUT`** — a mudança material desta ADR.

Sem ela, o item 1 é decorativo para metade dos destinos: bastaria ao worker falar com um serviço do
próprio host para sair da fronteira sem tocar em nenhuma regra.

**3. `web → worker:8443`** é liberado: é por esse canal que o valor da credencial viaja (ADR-0016).

**4. Retorno de conexão estabelecida** é aceito na direção `-o netops-edge0`. Sem isso, a resposta de
um destino autorizado volta por outra interface, não casa com nenhuma regra, e o Docker a descarta —
saída autorizada, volta silenciosamente perdida, e `tempo_limite` em toda verificação.

## O alcance exato da regra de `INPUT`

Cinco regras, **todas** com `-i netops-edge0`. O que isso significa, medido e não deduzido:

| Tráfego | Afetado? | Caso |
|---|---|---|
| Worker → serviço do host | **Sim, negado** salvo allowlist | 13 |
| Aplicação → host, pela bridge de borda | **Sim, negado** | 21 |
| SSH de operador para o host | **Não** — entra por outra interface | 18 |
| Contêiner de outra bridge (`docker0`) → host | **Não** | 19 |
| Chains gerenciadas pelo Docker | **Não tocadas** | 27 |
| Regra de terceiro na `DOCKER-USER` | **Preservada** | 23 |

O worker tem **uma única interface** (caso 20), e por isso está inteiramente coberto.

### O limite declarado

`web` está em **duas** bridges. Pela de borda a regra vale; pela de **dados** (`netops-data0`), não —
medido: `10.240.0.1:22` responde `CONECTOU`.

Isso era **limite, não defeito** na decisão original de 2026-08-31: a decisão aprovada tratava do
egress do **worker**, e o worker não está naquela bridge. Fechar a saída da aplicação pela rede de
dados ficou em **B-019**. **Adendo 2026-09-05 (Incremento 4.1)** fecha esse limite — ver seção
**Adendo — INPUT na bridge `netops-data0` (B-019)** ao final deste documento. A execução (W6)
permanece sujeita a confirmação explícita no momento e não está autorizada pelo só fato deste
adendo.

## Alternativas rejeitadas

**Allowlist dinâmica, alimentada pela aplicação**: devolveria ao tenant o poder de abrir o firewall
do host. Recusada explicitamente na decisão.

**Manter a política só em `DOCKER-USER`, aceitando o caminho para o host**: seria manter no
documento uma promessa que o mecanismo não cumpre — e a próxima pessoa a ler `sem-egress` concluiria
que está protegida.

**Bloquear `INPUT` inteiro vindo de contêineres**: derrubaria contêineres de outros projetos na mesma
máquina. A regra casa pela bridge **nomeada** desta instalação, e o caso 19 mede isso.

## Consequências

- **Uma instalação limpa não verifica conector nenhum** até que alguém preencha a allowlist. É a
  falha fechada funcionando, e está no quickstart e no README.
- **Duas camadas para manter em dia**: `CONNECTOR_ALLOWLIST` (aplicação, por host) decide se o
  segredo é resolvido; este arquivo (host, por CIDR e porta) decide se o pacote sai. Divergência
  entre elas aparece como conector que resolve e não conecta — `indisponivel`, no painel.
- **A validação ponta a ponta passou a EXIGIR a política aplicada.** Ela agora falha quando a
  política está desligada, que é o oposto do que acontecia antes.
- 27 casos em `deploy/host-firewall/tests/test_isolation.sh`, incluindo os de regressão que provam
  o que a regra **não** alcança.

## O que esta decisão NÃO autoriza

- **Nenhum destino que não esteja no arquivo.** Não há caminho de exceção temporária, nem variável
  de ambiente que afrouxe.
- **Nenhuma alteração da allowlist pela aplicação**, em nenhuma circunstância.
- **Nenhuma regra fora de `DOCKER-USER` e `INPUT`** — o caso 27 reprova.
- **Nenhum acesso do worker ao cofre ou ao banco.** A ADR-0010 continua inteira, e o caso 12 da
  validação de conector a mede a cada execução.

---

## Adendo — INPUT na bridge `netops-data0` (B-019)

- **Status do adendo**: Aceita (planejamento Incremento 4.1) · **Data**: 2026-09-05 · **Aceite PM**: 2026-09-05
- **Não altera** a decisão original sobre egress do worker nem a allowlist estática em
  `connector-allowlist.conf`.

### Contexto do adendo

O corpo desta ADR declarou como **limite** (não defeito à época) que `web` é dual-homed: INPUT com
`-i netops-edge0` não cobre a bridge de dados. Medido: pela `netops-data0`, a aplicação alcançava
serviços do host (ex. `10.240.0.1:22` → `CONECTOU`). Isso ficou em **B-019**.

### Decisão do adendo

1. **Espelhar** a política de `INPUT` também em **`-i netops-data0`**, com o mesmo espírito fail-closed
   da edge.
2. **Exceções explícitas** necessárias à plataforma na bridge de dados:
   - PostgreSQL na porta **5432**;
   - OpenBao na porta **8200**;
   - nos endereços/CIDR já usados pelo Compose da instalação.
3. **Negar** demais serviços do host à aplicação via data0 (incluindo SSH).
4. **Regressão obrigatória**: casos que provam PG/OpenBao alcançáveis pela app; SSH/host services
   negados via data0; política de edge/worker **inalterada** em intenção.
5. **Execução (W6)**: exige **confirmação explícita no momento** (D7). **Não** executar no **mesmo
   dia civil** que W5 (recreate do volume PostgreSQL / B-017). Manter ruleset pré-change versionado
   para rollback.

### O que este adendo NÃO autoriza

- Aplicar regras de firewall neste commit de documentação.
- Abrir INPUT amplo sem as exceções PG/OpenBao.
- Mudar egress do worker ou tornar a allowlist dinâmica.
- Pré-autorização permanente de W6.
