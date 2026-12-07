# ADR-0004 — Autenticação de serviço e escopo assinado na fronteira aplicação ↔ probe

**Status**: Aceita, com faseamento revisto em 2026-08-26 · **Data**: 2026-08-25
**Escopo**: mTLS no Incremento 1; declaração assinada no Incremento 2

> **Revisão 2026-08-26** — o relatório `/speckit-analyze` mostrou que a camada 2 (job token assinado)
> não tinha o que proteger no Incremento 1: o preflight é leitura pura, sem efeito colateral, e
> reapresentá-lo não causa dano. Construir emissão, verificação, `jti` e armazenamento compartilhado
> para servir um único endpoint de diagnóstico é infraestrutura especulativa.
>
> **Faseamento**: o Incremento 1 fica com **mTLS mais identidade de serviço verificada** — suficiente
> porque o worker, lá, não executa nada contra equipamento. A declaração assinada de curta validade
> passa a ser exigida no **Incremento 2**, junto com a primeira operação real contra equipamento de
> terceiros, onde escopo forjado tem consequência física. O ADR-0006 acompanha o mesmo adiamento.
>
> A auditoria das recusas, que faltava por completo, é resolvida pelo **ADR-0007**.
**Origem**: itens CHK045 e CHK046 do gate de qualidade

## Contexto

O ADR-0002 declara a fronteira entre a aplicação TypeScript e o serviço Python como fronteira de
confiança do sistema: só o serviço de rede resolve segredos no cofre e abre conexão com equipamentos.
A revisão de qualidade encontrou que o contrato `probe-v1` não definia mecanismo algum de autenticação
e trazia `org_id` como campo comum do corpo da requisição — ou seja, o escopo de tenant era um dado
forjável por qualquer coisa capaz de alcançar o serviço na rede interna. A declaração de fronteira de
confiança não tinha nada que a sustentasse.

## Opções consideradas

1. Rede interna confiável, sem autenticação entre serviços.
2. Segredo compartilhado estático no cabeçalho.
3. mTLS apenas.
4. mTLS mais job token assinado de curta validade carregando as claims de escopo.

## Decisão

Adotar a opção 4, em duas camadas complementares:

**mTLS** — o serviço de rede só completa handshake com cliente cujo certificado é emitido pela CA
interna da instalação. Responde *quem* está chamando.

**Job token assinado** — token de validade curta, na ordem de segundos, emitido pela camada de
aplicação, carregando `org_id`, `environment_id`, `sub` (operador humano), `device_id` autorizado,
`scope` e `jti`. Responde *em nome de quem* e *para qual alvo*.

O serviço revalida as claims antes de qualquer trabalho e recusa quando: a assinatura não confere, o
token expirou, o `jti` já foi usado, o `device_id` do corpo diverge do da claim, o `scope` não
contempla a ação, ou o `vault_path` cai fora do prefixo do par organização e ambiente das claims.
`org_id` e `environment_id` foram **removidos** do corpo da requisição — não existe caminho em que o
escopo chegue como dado livre.

## Trade-offs e impacto

**Segurança**: é o ponto inteiro da decisão. Uma camada só não basta: mTLS prova qual serviço chama
mas não distingue dois jobs do mesmo serviço; o token prova o escopo mas, sozinho, aceita conexão de
qualquer origem que o obtenha. Juntos, comprometer a rede interna não basta para forjar escopo, e
vazar um token dá uma janela de segundos limitada a um único dispositivo.

**Desempenho**: assinatura e verificação por job, mais handshake TLS. Irrelevante para uma operação
medida em segundos e disparada por ação humana.

**Escalabilidade**: neutro. A verificação é local ao serviço, sem consulta a estado compartilhado — a
exceção é o registro de `jti` consumidos, resolvida no **ADR-0006** com Redis compartilhado e prazo de
vida igual ou superior à validade da declaração.

**Operação**: negativo e concreto. A instalação passa a precisar de uma CA interna, emissão e rotação
de certificados para os dois serviços, e um par de chaves para assinar tokens.

Certificado expirado derruba a fronteira inteira, e o modo de falha **precisa** ser legível. Decidido
na revisão de 2026-08-26: falha de TLS ou certificado — expirado, inválido, não confiável ou revogado —
é classificada como estado próprio, com mensagem que identifica o certificado e a ação corretiva, e
**nunca** é apresentada como indisponibilidade ou inalcançabilidade do destino. A plataforma alerta
antes do vencimento dos certificados de serviço, porque o vencimento é previsível e a interrupção não
deveria surpreender ninguém.

## Consequências

- `contracts/probe-v1.yaml` ganha `securitySchemes` com `mutualTLS` e `jobToken`, o esquema
  `JobClaims`, e perde `org_id` do corpo.
- Duas novas categorias de veredito: `escopo_invalido` e `versao_credencial_indisponivel`.
- O material de instalação (`deploy/compose`) passa a incluir emissão da CA interna e dos
  certificados no procedimento inicial, e a rotação entra no procedimento de manutenção do ADR-0001.
- A revalidação no serviço é redundante com a verificação na aplicação — e essa redundância é
  deliberada: é o que sustenta o Princípio II quando a camada de aplicação falha.
- O armazenamento dos `jti` consumidos, e a idempotência que ele permite, estão no ADR-0006.
- A distinção entre erro de certificado e destino indisponível vale nas duas fronteiras: entre os
  serviços internos (Incremento 1) e entre o worker e o equipamento (Incremento 2).
