# Specification Quality Checklist: Automação Governada por IA — Corte B

**Status**: Planejamento aprovado · **Data**: 2026-09-11 · **Versão**: 1.0

---

## Content Quality

- [x] Visão clara (execução pós-Corte A)
- [x] Dependência 0042 declarada
- [x] AWX, catálogo, segregação, janelas, pré/pós, rollback, auditoria, limites
- [x] Fora de escopo: LLM real, tickets, W5/W6 Inc 4.1
- [x] Rastreabilidade PRD / Constitution / ADRs
- [x] Decisões D-5-B-01…10 **respondidas e incorporadas**

---

## Requirement Completeness

| Requisito | Spec | Contrato | Matriz | Nota |
|-----------|:----:|:--------:|:------:|------|
| FR-090 Catálogo | ✓ | ✓ | ✓ | publish = `admin_plataforma` |
| FR-091 Executar | ✓ | ✓ | ✓ | gestor/admin; ≠ solicitante |
| FR-092 Cancelar | ✓ | ✓ | ✓ | gestor/admin |
| FR-093 Janela | ✓ | ✓ | ✓ | 409 + exceção rollback auto |
| FR-094 Pré-checagem | ✓ | ✓ | ✓ | D-5-B-07 **A** |
| FR-095 Pós-checagem | ✓ | ✓ | ✓ | |
| FR-096 Rollback | ✓ | ✓ | ✓ | modo no playbook |
| FR-097 Limites | ✓ | ✓ | ✓ | piloto 2 linhas |
| FR-098 Segregação | ✓ | ✓ | ✓ | D-5-B-02 **B** |
| FR-099 Status/parcial | ✓ | ✓ | ✓ | |
| FR-100 Auditoria | ✓ | ✓ | ✓ | |
| FR-101 Isolamento | ✓ | ✓ | ✓ | |
| FR-102 Correlação | ✓ | ✓ | ✓ | |
| SR-090…100 | ✓ | ✓ | ✓ | ADRs aprovados |

---

## Feature Readiness

- [x] US1–US8
- [x] SC-090–SC-100
- [x] data-model v1.0
- [x] Contrato v2
- [x] Matriz **sem `?`**
- [x] ADRs 0029–0032 **Aprovados**
- [x] Autorização PM para código (T918) — **2026-09-11**; W5–W8-CorteB entregues (`86d6f6d`)

Código W5–W8-CorteB concluído neste incremento (AWX mock only).
