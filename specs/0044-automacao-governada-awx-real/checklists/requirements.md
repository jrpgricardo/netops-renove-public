# Specification Quality Checklist: AWX Real (laboratório)

**Status**: ✅ Aprovado — PM Ricardo, 2026-09-13 · **Data**: 2026-09-13 · **Versão**: 1.0

---

## Content Quality

- [x] Visão clara (mock → AWX real de lab; zero produção)
- [x] Dependência 0043 / ADRs 0028–0032 declarada
- [x] AWX dedicado, inventário, catálogo, launch, callback, pós/rollback, piloto
- [x] Fora de escopo: produção, Inc 4.1 W5/W6, LLM, tickets, cofre AWX
- [x] Rastreabilidade PRD / Constitution / ADRs
- [x] Decisões D-6-01…12 **respondidas e incorporadas** — todas **A**, PM Ricardo, 2026-09-13

---

## Requirement Completeness

| Requisito | Spec | Contrato | Matriz | Nota |
|-----------|:----:|:--------:|:------:|------|
| FR-110 Instância | ✓ | ✓ | ✓ | sem segredo |
| FR-111 Compose separado | ✓ | — | — | infra; D-6-02 |
| FR-112 Inventário lab | ✓ | ✓ | ✓ | |
| FR-113 Template 1:1 | ✓ | ✓ | ✓ | herdado + drift |
| FR-114 Hash | ✓ | ✓ | ✓ | |
| FR-115 Alinhamento | ✓ | ✓ | ✓ | |
| FR-116 Launch real | ✓ | ✓ | ✓ | após T1018 |
| FR-117 Alvo lab | ✓ | ✓ | ✓ | |
| FR-118 Piloto 2 pares | ✓ | ✓ | ✓ | D-5-B-06 |
| FR-119 Callback | ✓ | ✓ | ✓ | mTLS |
| FR-120 Pós/parcial | ✓ | ✓ | ✓ | |
| FR-121 Rollback | ✓ | ✓ | ✓ | ADR-0031 |
| FR-122 Saúde | ✓ | ✓ | ✓ | |
| FR-123 Runbooks | ✓ | — | — | W4 |
| FR-124 RLS | ✓ | ✓ | ✓ | |
| FR-125 Correlação | ✓ | ✓ | ✓ | |
| SR-110…121 | ✓ | ✓ | ✓ | ADRs aprovados |

---

## Feature Readiness

- [x] US1–US8
- [x] SC-110–SC-120
- [x] data-model v0.1
- [x] Contrato v3
- [x] Matriz **sem `?`**
- [x] ADRs 0033–0036 **✅ aprovados** (PM Ricardo, 2026-09-13)
- [x] Autorização PM para código (T1018) — **autorizado**, 2026-09-13
