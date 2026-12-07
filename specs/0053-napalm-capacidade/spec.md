# Disponibilidade de getters NAPALM por plataforma

**Branch**: `feature/napalm-get-facts` (continua o pacote de leitura)  
**Base de código**: HEAD do 0052  
**Status**: fatia local. Sem equipamento real.

## Critério do MVP

O PRD §4 pede, nos jobs de leitura, a **disponibilidade de comandos por plataforma**. Esta fatia declara quais getters o NetOps oferece para cada plataforma do catálogo, sem executar coleta e sem CLI arbitrária.

## Contrato

- Fonte: catálogo do produto alinhado ao NAPALM 5.2.0 e ao que o pacote 0052 já implementa.
- Plataforma `ios-xe` → driver `ios`: `get_facts`, `get_interfaces`, `get_route_to` (exige prefixo IPv4), `get_bgp_neighbors`.
- `get_lldp_neighbors` não é oferecido (não é vizinhança de roteamento neste produto).
- Plataforma fora do suporte NAPALM do produto: nenhum getter disponível; a resposta não inventa capacidade.
- Getter ausente da lista não é “coleção vazia com sucesso”; é `disponivel: false` ou simplesmente omitido da lista de disponíveis.
- `device.read`. O browser não envia host nem driver.

## Não escopo

CLI arbitrária, `get_config`, saída bruta, novos fabricantes, coleta live, push.
