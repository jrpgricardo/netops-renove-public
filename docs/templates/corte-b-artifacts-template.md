# Template — Incremento 5 / Corte B (Automação Governada · Execução)

Espelha `specs/0042-automacao-governada-corte-a/`. Substituir placeholders `[...]`.

## Árvore proposta

```
specs/0043-automacao-governada-corte-b/
├── spec.md
├── plan.md
├── data-model.md
├── quickstart.md
├── tasks.md
├── contracts/
│   ├── api-automacao-governada-v2.yaml   # ou extensão v1
│   └── permission-matrix.md
└── checklists/
    ├── requirements.md
    └── quality.md
```

## spec.md
- Dependência: Corte A (0042) implementado
- Visão: estágios 8+ (execução pós-aprovação, AWX, rollback)
- User stories, FR/SR (ex.: FR-090+), critérios de sucesso
- **Inclui explicitamente**: AWX, escrita em equipamento, execução real
- **Fora de escopo**: [itens futuros — LLM real, tickets, etc.]
- Decisões PM (D-5-B-01…)
- Rastreabilidade backlog/PRD §5, §8.4, §9

## plan.md
- Summary, pacotes W5–W8 (ou equivalente)
- Technical context: worker boundary, secret-bridge, allowlist
- Tabela "O que Corte B faz vs Corte A"
- Gates VM Linux, Compose, mTLS

## data-model.md
- Extensões: `automation_plan` (estados execução), `automation_execution`, jobs AWX
- Máquina de estados pós-`aprovado`
- Proibições e imutabilidade herdadas do Corte A

## contracts/
- OpenAPI: `POST .../executar`, callbacks, status execução
- permission-matrix: `automation.plan.execute`, `automation.execution.read`, etc.

## checklists/
- requirements.md: completude spec, zero `[NEEDS CLARIFICATION]`
- quality.md: Constitution, RBAC↔contrato, fail-closed audit

## tasks.md
- Fase 0: artefatos + PM approval
- Fases W*: migrações, lib/, API, UI, testes unit/contract/integration/e2e
- Fase gates: VM Linux explícita

## ADRs propostos (docs/adr/)
| ADR | Título sugerido |
|-----|-----------------|
| 0029 | Integração AWX como engine de execução externa |
| 0030 | Fronteira worker ↔ execução (sem PostgreSQL no worker) |
| 0031 | Rollback e compensação pós-execução |
| 0032 | Escrita em equipamento via allowlist + secret-bridge |

Reutilizar: ADR-0028 (pipeline), ADR-0026 (auditoria), ADR-0010 (worker), ADR-0020 (allowlist).

## Extras (pós-implementação Corte A)
- `docs/runbooks/automacao-governada-corte-b.md`
- Entrada em `docs/backlog.md`
- Sync `packages/contracts/rbac-matrix.md`
