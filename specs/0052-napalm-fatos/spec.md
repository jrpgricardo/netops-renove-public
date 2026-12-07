# Coleta somente-leitura NAPALM

**Branch**: `feature/napalm-get-facts`  
**Base**: `feature/oxidized-backup-diff` em `3fdb566`, para as migrations `0066`–`0069` sucederem a `0065`. O código não chama Oxidized.  
**Status**: pacote local de leitura. Não certifica equipamento real e não conclui o MVP.

## Critério do MVP

O PRD pede, sob demanda, fatos, estado de interface, rotas, vizinhos e comandos de leitura, com Nornir/NAPALM e mais de um alvo. Este pacote entrega quatro getters e um conjunto de até 8 dispositivos já autorizados.

Continuam fora: coleta em equipamento real, piloto de 50–300 dispositivos, CLI arbitrária, retenção de saída bruta, escrita e outros fabricantes. A descoberta por fabricante já existente não é NAPALM.

## Fonte

NAPALM 5.2.0 e Nornir 3.5.0, pinados em `apps/worker/pyproject.toml`. O Netmiko resolvido com o NAPALM foi 4.8.0. A imagem oficial instala com `pip install .`. No venv do worker, os dois pacotes importam e o driver `ios` carrega com `device is None`.

A plataforma cadastrada `ios-xe` usa o driver oficial `ios`. IOL não é driver. Outra plataforma é recusada antes de abrir sessão.

O usuário SSH, quando o cofre não o traz, segue o padrão já usado na sessão SSH do produto: `admin`.

## Getters

Cada ação chama um getter. Nenhum executa outro por baixo.

| Ação | Getter | Persistência |
|---|---|---|
| Fatos | `get_facts` | `0066` |
| Interfaces | `get_interfaces` | `0067` |
| Rotas | `get_route_to` | `0068` |
| Vizinhos | `get_bgp_neighbors` | `0069` |

O vizinho deste pacote é o par BGP. `get_lldp_neighbors` não é vizinhança de roteamento e não é chamado.

`get_route_to` no driver `ios` exige um destino IPv4. O prefixo informado é canônico (`10.0.0.1/24` vira `10.0.0.0/24`) e só essa forma segue para o driver. Prefixo inválido, retorno que não é dicionário e `NotImplementedError` viram `capacidade_nao_suportada`. Isso não é coleção vazia com sucesso, e o texto do driver não volta na resposta. `longer=True` não é pedido. Atributo que a base do NAPALM não documenta não é gravado.

`get_bgp_neighbors` com dicionário vazio é sucesso: o driver `ios` devolve `{}` quando o BGP não está ativo. Retorno que não é dicionário vira `capacidade_nao_suportada`. Chave ausente fica nula. A linha guarda a fonte e o timestamp.

## Conjunto

O Nornir só agenda a lista que o NetOps já autorizou. Não há inventário externo. Cada dispositivo é revalidado antes da coleta. Credencial, conexão e resultado ficam por dispositivo. A senha não entra no `Host`.

`NAPALM_COLETA_WORKERS` vale 1 por padrão e no máximo 4. Valor ausente ou inválido permanece serial. O conjunto aceita de 1 a 8 dispositivos. Não há retry de autenticação nem de identidade. Falha de um não apaga os outros e não vira sucesso do conjunto. A conexão da coleta fecha em sucesso e em falha.

Fatos e interfaces do conjunto aparecem na resposta da execução. A gravação desses dois getters continua nos botões do dispositivo. Rotas e vizinhos do conjunto são gravados.

## Identidade e fronteira

O pin comparado no handshake vai para um known_hosts temporário. O driver recebe `ssh_strict`, `alt_host_keys` e `alt_key_file`. O arquivo é apagado ao fim. `ssh_strict` não é desligado.

O browser não envia host, driver nem destino. A coleta usa `device.validate`; a leitura, `device.read`. A auditoria guarda identificador, resultado, driver, fonte e erro sanitizado. Não guarda payload, segredo nem configuração bruta. O worker não acessa banco nem cofre.

## Validação observada

Em 2026-10-15, nesta VM:

- NAPALM 5.2.0 e Nornir 3.5.0 importam no venv do worker; o `IOSDriver` carrega sem conexão;
- rotas canônicas, prefixo inválido sem abrir sessão, capacidade não suportada sem ecoar o texto do driver, vizinho BGP sem `get_facts` nem LLDP, falha sanitizada com conexão fechada;
- dois dispositivos no Nornir serial: a falha de um permanece e o sucesso do outro também;
- a organização B não lê fatos, interfaces, rotas nem vizinhos da A;
- a ficha renderiza rota, vizinho BGP e o estado do conjunto;
- typecheck e lint da fatia passaram.

Não houve coleta em equipamento real; a certificação em lab foi dispensada para fechar este pacote. A imagem do worker não foi reconstruída.

## Não escopo

Escrita, CLI arbitrária, LLDP como vizinhança de roteamento, novos fabricantes, simulador permanente, piloto de 50–300 dispositivos, push, merge, deploy e produção.
