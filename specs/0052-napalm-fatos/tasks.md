# Estado — 0052

- **Objetivo**: pacote local de coleta somente-leitura (fatos, interfaces, rotas IPv4, vizinhos BGP e conjunto limitado).
- **Branch**: `feature/napalm-get-facts`
- **Status**: **concluído** (lab dispensado). Continuação: `specs/0053-napalm-capacidade/`.
- **Último commit de código do pacote**: `bd4338a` · docs de fechamento `0fe7223`
- **Próximo passo**: incremento 0053 (disponibilidade de getters por plataforma).
- **Bloqueio**: nenhum.

## Tarefas

- [x] Spec e migration `0066`
- [x] `get_facts` no worker, com fechamento da conexão
- [x] API, auditoria e ficha
- [x] Pacote NAPALM 5.2.0 importável e driver `ios` carregado sem conexão
- [x] Pin entregue ao known_hosts que o Netmiko consulta
- [x] `get_interfaces`, migration `0067`
- [x] `get_route_to` com prefixo IPv4 canônico, migration `0068`
- [x] `get_bgp_neighbors`, sem tratar LLDP como vizinho de roteamento, migration `0069`
- [x] Conjunto Nornir sobre o inventário já autorizado
- [x] Resultado por dispositivo na ficha existente
- [x] Critério de aceite deste pacote na spec
- [x] Certificação em lab dispensada pelo PM

## Ainda fora deste pacote

Piloto de 50–300 dispositivos, CLI arbitrária, retenção de saída bruta NAPALM, escrita e outros fabricantes.
