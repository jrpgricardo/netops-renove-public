# ADR-0014 — Ambiente de validação de isolamento e gate de CI

**Status**: Aceita · **Data**: 2026-08-27 (desenho) / 2026-11-29 (implementação do gate) · **Escopo**: Incremento 1A.2 (T193)

## Contexto

Os casos de aceitação do isolamento de rede do worker (T188) exigem controle sobre `nftables`,
`br_netfilter` e a topologia de bridges do host. Um runner hospedado (`ubuntu-latest`) **não** dá
esse controle: a suíte de integração no CI principal **pula** esses casos e registra o motivo.

Uma garantia que ninguém executa é uma afirmação. O ambiente Linux homologado (T191/T192) já existe
(`deploy/host-firewall/ENVIRONMENT.md`, `validate-environment.sh`). Faltava o **gate de CI** que
bloqueia merge quando a política de isolamento regredir.

## Decisão

1. **Runner**: self-hosted Linux no laboratório Renove (VM `.80` / `.81` / `.82`), com labels
   `self-hosted`, `linux`, `netops-isolation`. O host precisa de Docker Engine, `nftables`,
   `sudo` sem TTY e bridges Compose (`netops-data0` / `netops-edge0`).
2. **Workflow**: `.github/workflows/isolation.yml` — dispara em `pull_request` / `push` que
   tocam `deploy/host-firewall/**` ou o próprio workflow, e em `workflow_dispatch`.
3. **O que executa**: `deploy/host-firewall/validate-environment.sh` (PKI → redes → apply →
   `tests/test_isolation.sh` → cleanup com `trap`). Saída ≠ 0 bloqueia o check.
4. **O que NÃO roda em `ubuntu-latest`**: a prova por IP. O CI principal (`ci.yml`) continua
   responsável por lint/tipos/unidade/cobertura e **declara** que isolamento não é coberto lá.
5. **Gate auxiliar no CI hospedado**: `ci.yml` confere que ADR-0014 e o workflow de isolamento
   existem (`test -f`), para que um PR que apague o gate falhe mesmo sem runner self-hosted.

## Por que `ubuntu-latest` não serve

- Sem `nftables` no host controlado pelo projeto.
- Sem bridges Docker com nomes fixos `netops-*`.
- Sem `br_netfilter` garantido.
- Um teste aproximado em contêiner provaria outra coisa e geraria falso verde.

## Consequências

- Merge que altera firewall exige runner self-hosted online; se o runner estiver ausente, o check
  fica `queued`/`failed` até alguém o recuperar — preferível a merge silencioso.
- Operação do runner: checklist em `docs/runbooks/ambiente-validacao-linux.md`.
- Isolamento ponta a ponta continua sendo evidência de VM; este ADR só automatiza o gate.

## Rastreabilidade

- T191, T192, T193 · T188 · ADR-0010 · ADR-0018 · B-019
