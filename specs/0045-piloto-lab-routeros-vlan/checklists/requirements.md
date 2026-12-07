# Checklist — Requirements (0045 RouterOS VLAN lab)

**Data**: 2026-09-15 · **Atualizado**: 2026-09-17 · **Spec**: 1.1 · **D-7 / ADRs**: ✅ aprovados

| # | Requisito | Artefato | OK? |
|---|-----------|----------|-----|
| 1 | US com aceite | spec.md | ☑ |
| 2 | In/out scope explícito | spec.md | ☑ |
| 3 | SC mensuráveis | spec.md | ☑ |
| 4 | Decisões PM numeradas e aprovadas | research.md D-7-* | ☑ |
| 5 | Modelo de dados | data-model.md | ☑ |
| 6 | Matriz sem `?` | contracts/permission-matrix.md | ☑ |
| 7 | Delta API / códigos | contracts/*delta* | ☑ |
| 8 | ADRs 0037 e 0038 **aprovados** | docs/adr/0037*, 0038* | ☑ |
| 9 | Tasks W0–W4 | tasks.md | ☑ |
| 10 | Plano de piloto | quickstart.md | ☑ |
| 11 | Quatro olhos / audit / OpenBao citados | research + ADR-0038 | ☑ |
| 12 | Proibição de implementação neste pacote W0 | spec/plan | ☑ |
| 13 | D-7-05 = bridge VLAN filtering | contrato-tecnico + ADR-0038 | ☑ |
| 14 | Faixa VLAN 3000–3010 | ADR-0038 + contrato | ☑ |
| 15 | Fase B leitura / SC-134-R / checklist operador | `fase-b-leitura-rb5009.md` + `checklists/fase-b-leitura.md` | ☑ (D-B-01…10 ✅ 2026-09-17; emenda ADR-0037 ✅) |

W0 docs: requisitos de planejamento fechados. Requisitos de **código** só após wave W1 explícita.  
Fase B (leitura): ver checklist dedicado antes de I/O HW.
