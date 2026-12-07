# Implementation Plan: Saúde de Conectores e Valor Operacional (1B)

**Branch**: `001b-saude-conectores` · **Data**: 2026-08-30 · **Spec**: [spec.md](./spec.md)

**Entrada**: verificação somente-leitura de Nautobot e Oxidized, executada pelo worker, com sete
estados distintos, erro sanitizado na origem, painel único e alerta na terceira falha consecutiva.

## Summary

O 1A entregou a fundação e a fronteira. O 1B é onde o operador **vê valor pela primeira vez**: a
resposta para "a plataforma está conseguindo falar com os meus sistemas?".

O incremento é deliberadamente estreito. Ele **não** sincroniza inventário, **não** lê configuração e
**não** dispara backup — e essa ausência é verificada por teste de contrato, não declarada em prosa
(SR-017). A superfície é exclusivamente de diagnóstico.

Tudo que o 1A entrega é consumido sem reconstruir: escopo por par, RBAC com negação por padrão,
trilha transacional, cofre sem leitura, canal mTLS com identidade de socket e claim assinada,
alertas com desduplicação, e o agendador com lease.

## Decisão que abre o incremento — resolução do segredo

A spec (FR-028, SR-015) diz que o worker é "único componente autorizado a resolver o valor de uma
credencial". O 1A.2 entregou o **oposto**: pela revisão de 2026-08-27 da ADR-0010, o worker não
alcança o OpenBao — sem token, sem endereço, sem cliente, sem rota de rede —, e três testes de
ausência mais uma regra de firewall provam isso.

**Decisão do responsável pelo produto, 2026-08-30: opção B — a APLICAÇÃO resolve e injeta o valor no
worker pelo canal mTLS interno.** O worker continua sem alcançar o cofre; o que muda é que a
aplicação ganha um caminho de leitura, e esse caminho é a exceção mais estreita que o produto tem.

### A exceção, com todos os limites que a acompanham

| Limite | Regra |
|---|---|
| **Onde** | Exclusivamente no fluxo interno de verificação de conector. Nenhum outro chamador. |
| **Quando** | Só depois de validar, nesta ordem: RBAC, tenant, ambiente, conector, credencial e allowlist de destino. Falhar qualquer uma delas **impede a leitura**. |
| **Onde vive** | Apenas em memória, pelo tempo da requisição. |
| **Onde NUNCA aparece** | Log, resposta HTTP, trilha de auditoria, fila, banco, arquivo, métrica. |
| **Para onde vai** | Somente ao worker, pelo canal mTLS interno já existente. |
| **No worker** | Usado durante a conexão ao conector e **descartado imediatamente**. Não persiste, não volta. |
| **Registro** | Cada invocação gera evento de auditoria **sanitizado** — sem valor, sem token. |
| **Superfície pública** | Nenhuma rota HTTP obtém ou devolve o segredo. |
| **Documentação** | ADR-0016 e emenda à Constitution (Princípio I). |

**Por que B e não as alternativas**: devolver o token ao worker (opção A) reabriria a rota que a
ADR-0010 fechou **por construção** — e a razão de fechá-la continua valendo: política de cofre é
garantia por configuração, que alguém afrouxa numa madrugada de incidente. Verificar sem credencial
(opção C) perderia dois dos sete estados que SC-014 exige distinguir.

**O que a opção B custa, dito em voz alta**: a aplicação passa a ter um caminho de leitura de segredo,
que o 1A não tinha. A mitigação não é a boa intenção de quem escreve o código — é que o caminho seja
**único, nomeado, guardado por seis validações e auditado em toda invocação**, com teste que reprova
qualquer segundo chamador.

## Technical Context

**Linguagem**: TypeScript 5.9 / Node 22 na aplicação; Python 3.12 no worker.
**Novos componentes**: nenhum. Sem serviço novo, sem dependência de infraestrutura nova.
**Clientes HTTP**: `httpx` no worker, já presente desde o 1A.2.
**Armazenamento**: PostgreSQL, com duas entidades novas sob RLS pelo par.
**Testes**: Vitest com Testcontainers; pytest no worker; conectores simulados em contêiner.
**Ambiente de validação**: VM Linux homologada, com Compose real — a verificação atravessa a
fronteira mTLS, e prová-la fora dela provaria outra coisa.
**Escala**: piloto — até 10 organizações, poucos conectores por ambiente. A verificação é disparada
por ação humana neste incremento.
**Desempenho**: tempo limite de 5 s por verificação (FR-046), configurável por ambiente.

## Constitution Check

| Princípio | Como o incremento o respeita |
|---|---|
| **I · Segurança por Padrão** | **Emendado por ADR-0016**, com a exceção acima. Fora dela, tudo permanece: sem segredo em log, tela, resposta, exportação ou trilha; sanitização na origem (SR-016). |
| **II · Segregação Multitenant** | `connector` e `connector_check` sob RLS pelo par. Credencial referenciada **do mesmo ambiente**, imposto pelo banco. Isolamento provado por mutação. |
| **III · Auditoria** | Cada verificação gera evento; cada resolução de segredo gera evento sanitizado. Gravados na transação da operação. |
| **IV · Somente-leitura** | A superfície é de diagnóstico. A ausência de escrita é **verificada por contrato** (SR-017, SC-018). |
| **V · Observabilidade** | Estado, duração e falhas consecutivas por conector (FR-046), no painel único (FR-044). |
| **VI · Produto antes de telemetria** | O painel é superfície de produto: estado, última verificação e **ação sugerida**, com rótulo textual além da cor. |
| **VII · Acessibilidade** | Rótulo textual além da cor; `axe` nas telas novas. |
| **Qualidade** | Piso de **90%** em `lib/connectors` e em `apps/worker/connectors`; 70% global. Piso aceito com demonstração de reprovação. |

**Nenhuma violação.** A exceção do Princípio I é emenda aprovada, não violação silenciosa.

## ADRs deste incremento

- **ADR-0016 — Resolução de segredo para verificação de conector**: a exceção, seus seis guardas, o
  que ela não autoriza, e por que as opções A e C foram rejeitadas.
- **ADR-0017 — Classificação dos estados de conector**: os sete estados, a precedência de TLS sobre
  tempo limite, e por que `resposta inválida` é distinta de `indisponível`.

## Project Structure

```
apps/web/lib/connectors/
  registry.ts        CRUD e validação de endereço (FR-027)
  secret-bridge.ts   A EXCEÇÃO: leitura guardada, auditada, sem retorno para fora
  check.ts           orquestra a verificação: valida, resolve, chama o worker, grava
  states.ts          os sete estados e seus rótulos acionáveis
apps/web/app/api/connectors/
  route.ts                 GET, POST, PUT
  [id]/check/route.ts      POST — dispara a verificação
apps/web/app/(org)/conectores/page.tsx
apps/worker/netops_worker/connectors/
  nautobot.py        cliente somente-leitura
  oxidized.py        cliente somente-leitura
  classify.py        sete estados, TLS sobre timeout
  sanitize.py        sanitização NA ORIGEM (SR-016)
db/migrations/0021_conectores.sql
deploy/compose/tests/simuladores/    sete estados, em contêiner
```

## Riscos

1. **A exceção do segredo vira precedente.** É o risco central. Mitigação: caminho único, nomeado,
   com teste que reprova qualquer segundo chamador de `secret-bridge.ts`.
2. **Nautobot e Oxidized reais podem não existir no piloto.** A spec já os trata como opcionais, mas
   simulado não descobre o que o serviço real faz de estranho. Mitigação: os simulados cobrem os sete
   estados; a validação contra serviço real fica declarada como pendente quando não houver.
3. **Tentação de usar o agendador.** Ele existe desde o 1A.2 e a verificação periódica está **fora do
   escopo**. Mitigação: nenhuma rotina em `scheduled_job` neste incremento.
4. **B-017 continua bloqueando promoção** — não desenvolvimento.

## Complexity Tracking

Nenhum desvio de simplicidade. Sem componente novo, sem dependência nova, sem serviço externo.
