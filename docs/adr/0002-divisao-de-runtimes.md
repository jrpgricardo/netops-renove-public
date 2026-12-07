# ADR-0002 — TypeScript na experiência, Python no acesso a equipamentos

**Status**: Aceita · **Data**: 2026-08-25 · **Escopo**: incremento 001

## Contexto

A plataforma precisa de uma camada de experiência densa para NOC (Princípio VII) e de acesso
multivendor confiável a equipamentos. Nornir, NAPALM e Netmiko concentram os drivers, o tratamento de
particularidades por fornecedor e a normalização de fatos — e são Python. O PRD já desenha "workers
isolados para Nornir/NAPALM".

## Opções consideradas

1. TypeScript na aplicação e serviço Python isolado para acesso a equipamentos.
2. Node puro, reimplementando o acesso multivendor.
3. Python full-stack.

## Decisão

Adotar a opção 1. A fronteira entre os dois runtimes é também a fronteira de confiança: somente o
serviço Python resolve segredos no cofre e abre conexão com equipamentos.

## Trade-offs e impacto

**Segurança**: positivo — a superfície que manipula segredo e fala com a rede do cliente fica isolada
em um processo com contrato estreito e sem acesso ao banco. O custo é uma fronteira a mais para
autenticar e auditar.

**Desempenho**: neutro. O salto de processo adiciona milissegundos, irrelevante diante de uma
validação medida em segundos.

**Escalabilidade**: positivo — o serviço de rede escala horizontalmente por conta própria, com limites
por organização, sem arrastar a camada web junto.

**Operação**: negativo — duas cadeias de dependência, dois formatos de empacotamento e dois conjuntos
de ferramenta de teste, para um time de 3 a 4 pessoas. É o principal custo desta decisão.

## Consequências

- O contrato `probe-v1` é versionado desde o início e mudança incompatível exige `/v2`.
- Um pacote de contratos compartilhado gera tipos para os dois lados, evitando divergência silenciosa.
- A opção 2 foi rejeitada por recriar o que já existe, contra a posição "integrar antes de recriar" da
  Constitution; a opção 3 foi rejeitada pelo custo na camada de experiência.
