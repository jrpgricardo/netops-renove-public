# ADR-0031 — Rollback e compensação pós-execução

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-11
**Data de proposta**: 2026-09-11 · **Data de aprovação**: 2026-09-11
**Escopo**: Incremento 5 / Corte B
**Origem**: spec `0043-automacao-governada-corte-b`; Constitution Princípio V; PRD §5 (rollback)

---

## Contexto

Constitution V: playbook de risco alto MUST declarar se possui rollback, em quais condições e qual
aprovação adicional. Execução parcial MUST ser reportada como parcial. IA não dispara escrita.

O Corte A não executa; rollback era inaplicável. No Corte B, pós-checagem pode falhar com a rede já
alterada. Três políticas:

**Opção A — Rollback automático** se `rollback_declared` e pós-checagem falhou:
- Compensa rápido; risco de compensar sem gestor na mesa.

**Opção B — Somente humano**:
- Nova execução de compensação, mesmas pré-checagens/janela/auditoria; atraso operacional.

**Opção C — Conforme o playbook**:
- Campo do catálogo escolhe A ou B por template; risco alto ainda exige declaração explícita.

---

## Decisão

Adotar **Opção C — conforme campo do playbook**, conforme **D-5-B-04** aprovada (2026-09-11).

Invariantes (não negociáveis mesmo se D-5-B-04 escolher A ou B):

1. Risco alto sem `rollback_declared` **não publica** no catálogo (422 `rollback_nao_declarado`).
2. Rollback **não** é CLI ad hoc: é playbook catalogado (ida ou compensação nomeada).
3. Compensação gera `automation_execution` nova com `compensates_execution_id`.
4. Mesma trilha fail-closed (ADR-0008): disparo de rollback sem `recordAudit` não chama AWX.
5. Segregação D-5-B-02 aplica-se ao rollback, salvo decisão PM em contrário documentada.
6. `sucesso_parcial` nunca é reescrito como `sucesso`.
7. Playbook sem rollback: `POST .../rollback` → 409 `rollback_indisponivel`.

---

## Decisões PM vinculadas (aprovadas 2026-09-11)

| ID | Tema | Decisão |
|----|------|---------|
| D-5-B-04 | Política de rollback | **C** — conforme campo do playbook |
| D-5-B-02 | Segregação | **B** — executor ≠ solicitante; aprovador pode executar (disparo humano de rollback). **Exceção lab RouterOS SC-134**: ADR-0039 (mesmo usuário OK se tiver `automation.plan.execute`) |
| D-5-B-03 | Janela | **A** — bloquear 409; **exceção**: rollback automático declarado após falha de pós-validação de execução ativa pode ocorrer fora da janela |
| D-5-B-08 | Timeout / retenção | 30 min / 90 dias |

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — Automático | Menor janela de dano | Escrita sem humano no instante da falha |
| B — Só humano | Máximo alinhamento ao Princípio V | Janela maior até compensar |
| C — Declarado no playbook (**proposta**) | Política por risco/template | Exige disciplina de catálogo (D-5-B-05) |

---

## Consequências (se aprovado)

- Modelo: `rollback_declared`, `rollback_conditions`, `compensates_execution_id`.
- Contrato v2: `POST /api/automacao/execucoes/{id}/rollback`.
- Testes SC-095 e SC-096 são gates de W8.
- Não cobre “rollback genérico de qualquer CLI”; só o declarado.

---

## Rastreabilidade

- Spec `0043-automacao-governada-corte-b/spec.md` — FR-096, US6
- ADR-0028 (plano imutável; regenerar ≠ compensar)
- ADR-0029 (compensação também via AWX)
- ADR-0008 (fail-closed)
- Constitution Princípio V
- PRD §5, §9
