# Specification Quality Checklist: Fundação Operacional Mínima (1A.1)

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-08-25
**Updated**: 2026-08-26 (rev. 4) — 1A dividido em 1A.1 e 1A.2 (ADR-0005 rev.4)
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

Revisão 4 de 2026-08-26. A spec tem **25 requisitos funcionais**, 11 de segurança e 8 critérios de
sucesso. As lacunas de numeração são deliberadas: cada requisito mantém o número que tinha, no
documento para onde foi. Identificadores são estáveis em toda a Fase 1 e nunca reutilizados.

| Faixa | Onde está |
|---|---|
| FR-001 a FR-016, FR-022 a FR-026, FR-036, FR-037, FR-040, FR-047 | 1A.1 |
| FR-017 a FR-021, FR-032 a FR-035, FR-038, FR-039, FR-041 a FR-043 | 1A.2 |
| FR-027 a FR-031, FR-044 a FR-046 | 1B |

**A divisão que finalmente reduziu volume**: 1A.1 tem **63 tarefas** e **um runtime só**, contra 93 do
1A inteiro. A instalação caiu de quatro serviços para três — sem worker, sem PKI interna, sem Python.
Essa simplificação não foi um efeito colateral: é o que torna o incremento demonstrável em uma sessão,
do login até a linha na trilha.

**A garantia que não foi adiada, e por quê**: empurrar a falha fechada inteira para o 1A.2 abriria, no
1A.1, uma janela em que uma operação crítica teria sucesso e o registro dela não existiria — o dano
exato que o ADR-0008 recusa. FR-047 fecha essa janela **sem nenhuma infraestrutura**: registro e
operação na mesma transação, e a falha ao gravar reverte tudo. É uma propriedade do banco, não um
componente. O que o 1A.2 acrescenta é o que a transação não alcança: eventos originados fora do
processo e incapacidade de persistir que se manifesta antes de qualquer transação existir. Ver R18.

**SR-008 ficou mais forte, não mais fraco**: no 1A.1 **nenhum componente lê** valor de segredo. A
aplicação escreve uma vez, na criação, e não tem caminho de volta — SC-009 comprova pela trilha do
próprio cofre, onde aparecem escritas e zero leituras. A permissão de leitura entra no 1B, restrita ao
worker.

**Três itens permanecem abertos de propósito**: CHK062, se o 1A.1 cabe no cronograma e quanto sobra
para 1A.2 e 1B; CHK063, se está acordado que a primeira demonstração de valor **operacional** é só ao
fim do 1B — o 1A.1 é demonstrável, mas para um administrador; e CHK064, o impacto de pôr a escrita da
trilha no caminho crítico de toda operação registrável.
