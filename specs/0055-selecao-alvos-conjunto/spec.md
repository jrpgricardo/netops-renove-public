# Seleção de alvos do conjunto NAPALM

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local de UI sobre o inventário já autorizado.

## Critério do MVP

O PRD §4 pede seleção por dispositivo, grupo por tag/site/plataforma ou lista explícita, sempre mostrando a quantidade de alvos antes da execução. O conjunto 0052 já tem lista explícita. Esta fatia acrescenta filtro por site e tag e exibe a quantidade escolhida (teto 8).

## Contrato

- Só dispositivos do inventário NetOps já carregado na ficha.
- Filtro por `site` e `tag` reduz a lista; a escolha continua explícita (checkbox).
- Ação “marcar filtrados” respeita o teto de 8.
- Quantidade de alvos visível antes de coletar.
- Sem inventário paralelo, sem host digitado, sem live.

## Não escopo

Novos getters, push, mudança do limite 8, seleção por plataforma além do que o filtro de lista já permite ao operador.
