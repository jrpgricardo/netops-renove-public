# Implementation Plan: Fundação Operacional Mínima (1A.1)

**Branch**: `001a1-fundacao-operacional-minima` | **Date**: 2026-08-26 | **Spec**: [spec.md](./spec.md)

**Revisão 4**: 2026-08-26 — 1A dividido em 1A.1 e 1A.2 (ADR-0005 rev.4). Este plano cobre o **1A.1**.
Fronteira com worker, ingestão de auditoria, preflight, sondagem da trilha, alertas, métricas e
retenção por tipo migraram para [`001a2`](../001a2-endurecimento-fronteira/spec.md), que recebe plano
próprio só após a convergência deste.

## Summary

Entregar um **vertical slice demonstrável** da fundação segura: alguém entra na plataforma, é
reconhecido, opera dentro de um escopo que não vaza, referencia um segredo sem nunca vê-lo, e cada uma
dessas ações deixa um registro que ninguém consegue apagar — do login até a linha na trilha.

A instalação são **três serviços**: aplicação, banco e cofre. Não há worker, não há PKI interna, não
há runtime Python. Essa simplificação é consequência direta da divisão, e é o que torna o 1A.1
demonstrável em uma sessão.

Três decisões sustentam o gate de segurança, e nenhuma delas exige infraestrutura adicional:

- **Isolamento no banco**, por segurança em nível de linha sobre o par organização e ambiente, em papel
  sem `BYPASSRLS`. Um `WHERE` esquecido devolve vazio, não dado de outro cliente.
- **Segredo nunca lido.** A aplicação escreve o segredo no cofre uma única vez, na criação, e não tem
  caminho de leitura. A ausência é verificável na trilha do próprio cofre.
- **Auditoria na mesma transação** da operação (FR-047). Falha ao gravar reverte a operação. É falha
  fechada por construção — a propriedade que, sem ela, exigiria sondagem, alerta e runbook para ser
  aproximada.

## Technical Context

**Language/Version**: TypeScript 5.x sobre Node.js 22 LTS. **Sem Python neste incremento** — o worker
entra no 1A.2.

**Primary Dependencies**: Next.js 15 (App Router), Tailwind CSS, shadcn/ui, Zod, Drizzle ORM, Argon2;
OpenBao (compatível com HashiCorp Vault)

**Storage**: PostgreSQL 16 com Row-Level Security sobre organização **e** ambiente; trilha
somente-adição com `UPDATE`/`DELETE` revogados no papel da aplicação e trigger de bloqueio; descarte
por retenção sob papel administrativo separado; segredos exclusivamente em OpenBao, referenciados por
caminho e versão

**Testing**: Vitest (unidade) e Playwright (ponta a ponta); Testcontainers para exercitar RLS, grants
da auditoria e a **reversão por falha de gravação** contra PostgreSQL real — o teste de FR-047 injeta
falha na inserção da trilha e exige que a operação não sobreviva

**Target Platform**: Linux em contêineres, instalado no ambiente do cliente via Docker Compose, sem
exigência de acesso à internet em tempo de execução

**Project Type**: Aplicação web com banco e cofre (três serviços, um runtime)

**Performance Goals**: configuração completa do vertical slice em ≤ 10 min (SC-001). **p95 das
operações administrativas em até 500 ms** sob a carga do piloto, com a escrita transacional de
auditoria incluída no caminho (FR-048, SC-020) — a medição é linha de base desde a primeira entrega, e
exceder o limite abre ADR em vez de afrouxar FR-047. Metas de disponibilidade entram no 1A.2.

**Janela de implementação**: **no máximo duas semanas** com equipe enxuta, por decisão de priorização
de 2026-08-26. O 1A.1 é fundação prioritária. Após a convergência, 1A.2 e 1B são **reestimados com
base em evidência** — não se assume que o MVP inteiro cabe no prazo original sem revisão.

**Piso de cobertura** (Constitution v1.1.0): **70% de linhas no conjunto do repositório** e **90% nos
módulos de risco crítico** — `apps/web/lib/{scope,rbac,audit,vault}`. Medição por relatório de linhas
do Vitest, consolidado no CI. O incremento não converge abaixo do piso.

**Constraints**: nenhum segredo lido por componente algum; nenhuma consulta capaz de atravessar
organizações ou ambientes; auditoria sem caminho de edição na aplicação; nenhuma operação registrável
pode ter sucesso sem seu registro; operação possivelmente sem saída para a internet

**Scale/Scope**: até 10 organizações por instalação, com 2 a 4 ambientes cada; 5 telas administrativas;
26 requisitos funcionais, 11 de segurança e 9 critérios de sucesso

## Constitution Check

Avaliação contra a Constitution **v1.1.0**.

| # | Princípio | Como o desenho atende | Gate |
|---|---|---|---|
| I | Segurança por Padrão | Segredo vive só no OpenBao; a aplicação escreve uma vez e **não tem caminho de leitura** (SR-008). SC-009 comprova por zero leituras na trilha do cofre. Varredura de segredos no CI. | PASS |
| II | Segregação Multitenant | RLS exigindo `app.current_org` **e** `app.current_env` por transação, em papel sem `BYPASSRLS`. Teste de isolamento obrigatório, cobrindo também ambientes da mesma organização. | PASS |
| III | LGPD, Mínimo Privilégio e Auditoria Imutável | RBAC negado por padrão a partir de matriz única, por par organização e ambiente. `audit_log` com `UPDATE`/`DELETE` revogados e trigger. **FR-047**: registro e operação na mesma transação — nenhuma operação registrável sobrevive sem registro. | PASS |
| IV | Integrações Multivendor Desacopladas | Cofre atrás de interface própria, com contrato versionado. Ponto de extensão da allowlist declarado e versionado sem implementação (FR-040). | PASS |
| V | Operação Crítica com Humano no Circuito | Nenhuma operação deste incremento alcança equipamento nem sistema externo. | PASS |
| VI | Observabilidade como Requisito de Produto | Logs estruturados sem segredos e correlação ponta a ponta (FR-036, FR-037). Métricas com limiares e saúde como superfície de produto entram no 1A.2, com os componentes que as justificam. | PASS |
| VII | Interface Operacional NOC/SRE | Interface **administrativa mínima**, existente para validar os controles: tabelas densas, rótulo textual além da cor, navegação por teclado. | PASS |
| — | Qualidade, Testes e Compatibilidade | Piso de cobertura declarado acima. Risco crítico com unidade, integração e caso negativo contra banco real. | PASS |
| — | Decisões Arquiteturais | Oito ADRs, com 0005 em rev.4. | PASS |

**Nota sobre o Princípio VI**: adiar métricas e painel para o 1A.2 é defensável porque o 1A.1 tem três
serviços e nenhuma fronteira entre processos — o que há para observar cabe em log estruturado. Quando o
worker existir, a observabilidade deixa de ser opcional e vira o FR-038/FR-039 do 1A.2.

## Project Structure

### Documentation (this feature)

```text
specs/001a1-fundacao-operacional-minima/
├── plan.md · spec.md · research.md · data-model.md · quickstart.md · tasks.md
├── contracts/
│   ├── product-api-v1.yaml      # API de produto
│   ├── rbac-matrix.md           # Matriz de permissão — fonte única de FR-010
│   └── allowlist-extension.md   # Ponto de extensão de FR-040
└── checklists/{requirements.md, quality.md}
```

### Source Code (repository root)

Toda pasta citada por alguma tarefa aparece aqui, e nenhuma tarefa referencia caminho ausente.

```text
apps/
└── web/                              # Next.js 15 — único runtime deste incremento
    ├── app/
    │   ├── (auth)/                   # login, redefinição de segredo
    │   ├── (org)/                    # rotas sob organização e ambiente ativos
    │   │   ├── ambientes/            # ambientes e unidades operacionais
    │   │   ├── usuarios/             # usuários e perfil por ambiente
    │   │   ├── credenciais/          # escrita única, rotação, revogação
    │   │   ├── auditoria/            # consulta e exportação
    │   │   └── saude/                # banco e cofre
    │   └── api/                      # rotas da API de produto
    ├── components/                   # shadcn/ui + componentes densos
    ├── lib/
    │   ├── scope/                    # organização, ambiente e unidade ativos
    │   ├── auth/                     # sessão, revogação, limites, origem confiável
    │   ├── rbac/                     # matriz e verificação negada por padrão
    │   ├── audit/                    # escrita transacional e redação
    │   ├── retention/                # prazo padrão e descarte
    │   ├── vault/                    # cliente OpenBao — escrita e referência
    │   └── observability/            # correlação e logs estruturados
    └── tests/{unit,integration,e2e,contract,support}/

packages/contracts/                   # esquemas compartilhados + tipos gerados
db/{migrations,maintenance}/          # schema, RLS, grants, descarte administrativo
deploy/compose/{openbao/policies,maintenance}/   # web, postgres, openbao
docs/adr/                             # 0001 a 0008
.github/workflows/                    # CI: testes, contratos, segredos, cobertura
```

**Structure Decision**: uma aplicação executável, um pacote de contratos, migrações e manutenção de
banco em `db/`, material de instalação em `deploy/compose`. A estrutura de dois runtimes do ADR-0002
permanece válida como destino — `apps/worker` simplesmente ainda não existe, e nasce no 1A.2.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Cofre dedicado (OpenBao) como terceiro componente | O Princípio I exige que o valor do segredo não seja persistido pela aplicação. Cofre separado dá custódia e política por caminho. | Cofre embutido no PostgreSQL deixaria o segredo no mesmo banco da aplicação, enfraquecendo a separação que o princípio busca. |
| Dois níveis de isolamento (organização e ambiente) na RLS | O PRD §1 exige separar clientes, ambientes e unidades; produção e laboratório do mesmo cliente não podem se enxergar. | Isolar só por organização deixaria um erro em laboratório alcançar produção do mesmo cliente. |
| Escrita da trilha no caminho crítico de toda operação | FR-047 dá falha fechada por construção. Sem ela, o 1A.1 teria janela em que operação crítica tem sucesso sem registro. | Auditoria assíncrona é mais rápida e abre exatamente essa janela. Adiar a garantia inteira para o 1A.2 entregaria auditoria de melhor esforço — pior que nenhuma, porque induz confiança que não se sustenta. **O custo é medido, não assumido**: FR-048 fixa p95 ≤ 500 ms e, se for excedido, a saída é ADR de otimização — nunca remover a garantia. |

**Retirado nesta revisão**: worker, PKI interna, runtime Python e o quarto serviço. Voltam no 1A.2,
com a fronteira que os justifica.
