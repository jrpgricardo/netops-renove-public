# Runbook — isolamento de rede do worker

**Quando usar**: `test_isolation.sh` falhou, `apply.sh verify` recusou, ou a instalação não sobe por
causa da política de isolamento.

## O que está em jogo

O worker não pode alcançar PostgreSQL nem OpenBao. Não é preferência de arquitetura: é o que sustenta a
afirmação de que um worker comprometido não chega ao segredo nem ao banco. As outras barreiras — ausência
de `BAO_TOKEN`, ausência de `DATABASE_URL`, ausência de driver — continuam de pé, mas são as que a
política existe para não precisar ser a única linha.

## Diagnóstico

```bash
sudo nft list table inet netops_isolation      # a política está carregada?
ip link show netops-edge0 && ip link show netops-data0   # as bridges existem com o nome fixo?
cd deploy/host-firewall && ./tests/test_isolation.sh     # o bloqueio vale por nome E por IP?
```

| Sintoma | Causa provável | Ação |
|---|---|---|
| `tabela ausente` | política nunca aplicada, ou host reiniciado sem a unidade | `sudo ./apply.sh` |
| `bridge não encontrada` | redes recriadas sem os nomes fixos | conferir `driver_opts` no compose e recriar as redes |
| bloqueio por nome passa, **por IP falha** | política ausente, ou ambiente não homologado | se for Docker Desktop/OrbStack, é esperado — **não** é instalação válida |
| `web:3443` inalcançável | a política cortou o destino permitido | conferir a ordem das regras: negação antes da permissão |

## Contenção

Se a política não puder ser restabelecida, **pare o worker**:

```bash
docker compose -f deploy/compose/docker-compose.yml stop worker
```

Um worker de pé sem a política tem rota até o banco e até o cofre. Parar o worker custa a ingestão de
eventos originados nele — que é retida na fila local e reenviada depois (FR-021, ADR-0010).

## O que NÃO fazer

- **Não** desabilite a política "temporariamente" para destravar uma instalação. O temporário sobrevive
  ao incidente, e a rota volta sem que ninguém registre que voltou.
- **Não** conceda `NET_ADMIN` ao worker para ele "se configurar". Um processo que pode reescrever a
  regra que o contém não está contido.
- **Não** fixe IPs de contêiner nas regras para "resolver" um casamento que falhou. IP muda na
  recriação, e a regra passa a não casar com nada — falhando aberta, em silêncio.
- **Não** aceite o teste por nome como prova. Ele passou em 2026-08-27 com o isolamento furado.

---

## Egress do worker e a política em `INPUT` (2026-08-31, ADR-0018)

### O que mudou

O worker deixou de ter egress negado em bloco e passou a alcançar **exatamente** o que a allowlist
administrativa do host nomeia. E a política passou a viver **em duas chains**.

### Por que `INPUT` entrou

`DOCKER-USER` é consultada no **FORWARD**, e FORWARD só vê o que o host **roteia**. Tráfego de
contêiner para um endereço **do próprio host** é **INPUT**.

De 2026-08-27 a 2026-08-31, `sem-egress` prometia "nenhuma saída" e o worker alcançava qualquer
serviço escutando no host — o SSH inclusive. Se você leu a política antes dessa data e concluiu que
o host estava protegido do worker, **a conclusão estava errada**, e não por sua causa.

### O que a mudança NÃO afeta

Medido, não deduzido — cada linha tem um caso em `tests/test_isolation.sh`:

| Você faz | Continua funcionando? |
|---|---|
| SSH para o host | **Sim** (caso 18) |
| Rodar contêiner de outro projeto em `docker0` | **Sim**, inclusive falando com o host (caso 19) |
| Ter regra própria na `DOCKER-USER` | **Sim**, preservada na limpeza (caso 23) |
| Docker gerenciar as chains dele | **Sim**, intactas (caso 27) |

As cinco regras de `INPUT` exigem `-i netops-edge0`. O caso 17 reprova se alguma perder essa
restrição.

### Operar a allowlist

`deploy/host-firewall/connector-allowlist.conf`:

```
dns 10.0.0.53
destino 198.51.100.0/24 443
```

```bash
sudo deploy/host-firewall/netops-isolation.sh apply
sudo deploy/host-firewall/netops-isolation.sh verify   # diz quantos destinos autoriza
```

**Reaplicar não derruba conexão em curso** — a regra `established` vem primeiro, e o caso 6 mede
exatamente isso: uma conexão aberta antes atravessa remoção e reaplicação.

### Sintomas e o que eles significam

| Sintoma | Causa provável |
|---|---|
| Todo conector em `indisponivel`, e o registro funcionou | Destino não está na allowlist do **host** |
| A verificação nem começa, recusa antes de sair | Destino não está em `CONNECTOR_ALLOWLIST` da **aplicação** |
| Todo conector em `tempo_limite` | A regra de **retorno** sumiu — a saída passa e a volta se perde |
| `apply` recusa e não aplica nada | Curinga ou linha malformada na allowlist. Ela diz a linha |
| Nada verifica numa instalação nova | A allowlist nasce **vazia**. É esperado: falha fechada |

### O que continua aberto, e não é descuido

`web` está em duas bridges. Pela de borda a regra vale; pela de **dados** (`netops-data0`), não —
`10.240.0.1:22` responde. A decisão aprovada trata do egress do **worker**, e o worker não está
naquela bridge. Está registrado como **B-019**, para decisão, e não foi ampliado por conta própria.
