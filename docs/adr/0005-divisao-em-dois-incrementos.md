# ADR-0005 — Divisão do escopo em incrementos

**Status**: Aceita, revisada em 2026-08-26 (rev. 4)

> **Revisão 4 — divisão do 1A em 1A.1 e 1A.2.** A rev. 3 separou fundação de conectores, mas o 1A
> sozinho seguia com 93 tarefas, e o gate registrou em CHK062 que isso provavelmente não cabia no
> cronograma. O responsável pelo produto dividiu de novo.
>
> **1A.1 — Fundação operacional mínima**: escopo, autenticação, RBAC, isolamento, cofre, auditoria
> append-only mínima, interface administrativa mínima e testes de segurança. É um **vertical slice
> demonstrável**, com três serviços — aplicação, banco e cofre. Sem worker, sem PKI, sem Python.
>
> **1A.2 — Endurecimento e fronteira de execução**: mTLS e identidade de serviço, ingestão de
> auditoria, preflight, retenção operacional completa, sondagem de escrita da trilha, alerta imediato,
> runbook e testes de falha fechada.
>
> **Uma garantia não foi adiada.** Empurrar a falha fechada inteira para o 1A.2 abriria, no 1A.1, uma
> janela em que operação crítica teria sucesso sem registro. FR-047 fecha essa janela sem
> infraestrutura: registro e operação na mesma transação. Falha ao gravar reverte a operação. O que o
> 1A.2 acrescenta é o que a transação não alcança — eventos originados fora do processo e incapacidade
> de persistir que se manifesta antes de qualquer transação existir. Ver R18.
>
> **1B permanece bloqueado até 1A.1 e 1A.2 convergirem.**

> **Revisão 3 — divisão do Incremento 1 em 1A e 1B.** A rev. 2 realinhou o escopo ao PRD, mas o volume
> subiu para 99 tarefas, e o gate registrou em CHK062 que isso provavelmente esgotava o cronograma de
> 6 a 8 semanas do PRD antes de entregar a Fase 1 inteira. O responsável pelo produto decidiu dividir.
>
> **1A — Fundação mínima segura**: escopo, autenticação, RBAC, isolamento, cofre, auditoria append-only
> com retenção mínima, mTLS e identidade de serviço, ingestão de auditoria, preflight sem
> materialização de segredo, testes de segurança e uma interface administrativa mínima cuja razão de
> existir é **validar os controles**.
>
> **1B — Saúde de conectores e valor operacional**: Nautobot e Oxidized somente leitura, verificação no
> worker, painel de saúde, erro sanitizado, alerta após três falhas, métricas e testes de conector.
>
> **1B não começa antes de 1A convergir.** Juntos cobrem a Fase 1 do PRD: a divisão é de
> sequenciamento, não de escopo, e nada da Fase 1 foi descartado.
>
> Consequência que a divisão assume: o 1A continua sem entregar nada que o operador de NOC use no
> turno. A diferença em relação à rev. 1 é que agora existe um 1B curto e definido logo atrás, em vez
> de um horizonte indeterminado. · **Data**: 2026-08-26 · **Escopo**: specs 001 e 002

> **Revisão 2 — realinhamento ao PRD.** A rev. 1 desta decisão produziu um Incremento 1 que não
> entregava nada que o operador de NOC usasse no turno, e isso foi registrado aqui como consequência
> aceita. O relatório `/speckit-analyze` classificou o mesmo ponto como **bloqueador de governança**: o
> PRD define a Fase 1 como fundação **mais** integração Nautobot e Oxidized, e a Constitution manda
> resolver divergência a favor do PRD ou atualizá-lo explicitamente — nenhuma das duas tinha ocorrido.
>
> **Decisão do responsável pelo produto em 2026-08-26**: não alterar o PRD; ajustar o incremento.
> Entram a saúde somente-leitura dos conectores Nautobot e Oxidized — estado, última verificação, erro
> sanitizado e auditoria — como valor demonstrável. Saem, para o Incremento 2, a semântica e o serviço
> de destinos autorizados, a declaração de escopo assinada e a idempotência, todos sem consumidor aqui.
> Sincronização, inventário, importação e backup **não** entram: apenas diagnóstico.
>
> O resultado é um incremento de esforço semelhante, mas com o esforço deslocado de infraestrutura
> especulativa para valor que o cliente enxerga na Fase 1.

## Contexto

A especificação unificada chegou a 46 requisitos funcionais, 13 de segurança, 4 ADRs e três entradas
em Complexity Tracking. O gate de qualidade evidenciou três sintomas de escopo excessivo, e não de
desenho ruim:

1. Uma fundação inteira — identidade, perfis, auditoria, cofre, destinos autorizados, fronteira
   interna autenticada — precisa existir antes de o primeiro dispositivo ser cadastrado. Nada da
   funcionalidade de rede é demonstrável antes dela.
2. O critério SC-010 só é mensurável com laboratório físico ou imagens homologadas por fornecedor,
   uma dependência de cronograma que não pertence à mesma janela da fundação.
3. Cada correção do gate ampliou o escopo em vez de reduzi-lo: ambiente como segundo nível de
   isolamento, PKI interna, armazenamento compartilhado de identificadores de job.

## Opções consideradas

1. Manter um incremento único, com o risco de nada ser entregue até tudo estar pronto.
2. Dividir em dois: fundação segura e, sobre ela, cadastro e validação de dispositivos.
3. Dividir em três, separando também a fronteira interna autenticada da fundação de dados.

## Decisão

Adotar a opção 2.

**Incremento 1 — Fundação Segura da Plataforma**: organização, ambiente e unidade operacional;
autenticação e perfis; isolamento por tenant e ambiente; cofre e ciclo de vida de credenciais;
auditoria imutável com retenção e descarte administrativo; destinos autorizados com semântica de
avaliação; fronteira autenticada entre aplicação e worker; observabilidade, contratos e testes.

**Incremento 2 — Cadastro e Validação de Dispositivos**: cadastro pendente local, vínculo de
credencial, os três métodos de conexão, validação de conectividade, descoberta inicial e o
versionamento de credencial que invalida vereditos.

Duas fronteiras precisaram ser definidas pela divisão:

- **Destinos autorizados** ficam divididos: a lista, a semântica de avaliação e seus testes no
  Incremento 1; os pontos de aplicação — recusar cadastro, recusar conexão — no Incremento 2, porque
  esses fluxos ainda não existem.
- **Worker sem dispositivos**: o Incremento 1 entrega o envelope de segurança e o expõe por uma
  verificação de preflight, que valida escopo e resolve a referência de credencial no cofre sem tocar
  em equipamento. Assim a fronteira é testável de forma independente, em vez de ficar como código
  sem consumidor.

## Trade-offs e impacto

**Segurança**: positivo. A fundação recebe atenção própria, e não como pré-requisito apressado de
uma funcionalidade mais visível. Os controles críticos — isolamento, auditoria, custódia de segredo —
passam a ter gate e testes próprios antes de existir superfície de rede.

**Desempenho**: neutro. A divisão é de entrega, não de arquitetura.

**Escalabilidade**: neutro no sistema; positivo no processo. Um time de 3 a 4 pessoas consegue
convergir 36 requisitos, não 59.

**Operação**: negativo no curto prazo. O Incremento 1 não entrega nada que o operador de NOC use no
turno: ele entrega a base sobre a qual isso será construído. A demonstração de valor para o cliente
fica adiada, e isso conflita com a meta do PRD de demonstrar valor em cinco dias úteis — o que a
divisão torna explícito em vez de mascarar.

## Consequências

- `specs/001-cadastro-dispositivos-multivendor` renomeado para `specs/001-fundacao-segura-plataforma`;
  criado `specs/002-cadastro-validacao-dispositivos`. Histórico preservado por `git mv`.
- Identificadores renumerados por incremento, com tabela de-para em cada spec. A convenção anterior de
  estabilidade global de IDs é substituída por estabilidade **dentro de cada spec**, mais rastreio
  explícito.
- Tarefas de implementação do Incremento 2 não são geradas antes da convergência do Incremento 1.
- O Incremento 2 recebe agora apenas spec e checklists; plano, contratos e modelo de dados são feitos
  após a convergência do 1, porque dependem do que ele fechar na prática.
- A reconciliação com o Nautobot, antes citada como direção, passa a ser explicitamente um
  Incremento 3.
