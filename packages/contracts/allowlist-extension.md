# Destinos Autorizados — ponto de extensão (FR-040)

**Incremento 1** · 2026-08-26

Este documento é o **contrato do ponto de extensão**. Ele não descreve nada implementável neste
incremento: não há API, interface nem regra de avaliação em `001`.

## Por que só o contrato

A lista de destinos autorizados é um gate sobre fluxos que **ainda não existem** — cadastro de
dispositivo e abertura de conexão, ambos no Incremento 2. Construir a semântica aqui produziria uma
política sem consumidor, testada apenas contra si mesma. O que se trava agora é a **forma da
interface**, para que o Incremento 2 a preencha sem renegociar a fronteira.

## O que fica travado

Uma avaliação recebe um destino e o escopo, e responde:

| Campo | Significado |
|---|---|
| `covered` | `true`, `false` ou `indeterminate` |
| `matched_entry` | entrada que cobriu, quando `covered = true` |
| `resolved_addresses` | endereços obtidos na resolução, quando o destino é nome de domínio |
| `policy_conflict` | presente quando o desempate não resolveu e a avaliação negou por padrão |

Três invariantes que o Incremento 2 **não** pode afrouxar:

1. `indeterminate` (falha de resolução) é distinto de `false` (não coberto). Confundir os dois faz o
   operador diagnosticar rede quando o problema é política, e vice-versa.
2. Lista vazia significa **nenhum destino autorizado** — nunca "todos".
3. Empate irresolvível **nega por padrão** e registra conflito de política, em vez de escolher.

## O que o Incremento 2 define

Semântica completa, regra de desempate, serviço consultável e os dois pontos de aplicação, em
`specs/002-cadastro-validacao-dispositivos/spec.md`, FR-024 a FR-028 **daquele documento**. A regra de desempate aprovada é:
entrada mais específica vence — maior prefixo de faixa, correspondência exata de nome sobre curinga —
e, persistindo o empate, negar e registrar conflito.
