# ADR-0001 — Instalação no ambiente do cliente

**Status**: Aceita · **Data**: 2026-08-25 · **Escopo**: incremento 001

## Contexto

O PRD lista "confirmar o ambiente de implantação" como decisão a fechar antes do desenvolvimento.
Os requisitos FR-031 e FR-032 exigem conexão real ao equipamento, o que torna a decisão bloqueante:
sem definir onde a plataforma executa, não há como especificar como ela alcança a rede de
gerenciamento do cliente.

## Opções consideradas

1. Instalação única no ambiente do cliente, via contêineres.
2. Plano de controle hospedado pela Renove com coletor instalado no cliente.
3. Plano de controle hospedado pela Renove alcançando o cliente por túnel dedicado.

## Decisão

Adotar a opção 1 para o incremento 001. A instalação permanece internamente multitenant: organização
e ambiente continuam sendo a fronteira de isolamento, conforme PRD §1 e Princípio II, mesmo em
instalação dedicada a um cliente.

## Trade-offs e impacto

**Segurança**: positivo — nenhuma credencial de equipamento sai do perímetro do cliente e não há
superfície de exposição na internet. Em contrapartida, a Renove passa a depender do rigor operacional
do cliente para atualização e endurecimento da instalação.

**Desempenho**: positivo — latência de rede até os equipamentos é mínima, o que ajuda a sustentar
SC-009.

**Escalabilidade**: negativo no eixo de operação multi-cliente — cada cliente é uma instalação a
atualizar. O modelo não escala para dezenas de contas sem a opção 2, que continua sendo o alvo.

**Operação**: a instalação não pode assumir saída para a internet em tempo de execução; imagens,
dependências e catálogo precisam estar disponíveis offline. Atualização passa a exigir janela
acordada com o cliente.

## Consequências

- `deploy/compose` é artefato de produto, não de desenvolvimento.
- A multitenancy não pode ser simplificada por a instalação ser dedicada — isso seria dívida direta
  contra a opção 2.
- Migrar para a opção 2 no futuro exige extrair do `probe` um coletor com conexão de saída; o
  contrato `probe-v1` já isola essa fronteira.
