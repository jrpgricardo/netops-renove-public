# Checklist — Quality (0045 RouterOS VLAN lab)

**Data**: 2026-09-15 · **W0** pós-aprovação D-7

| # | Critério de qualidade | OK? |
|---|----------------------|-----|
| 1 | Nenhum segredo/IP de RB5009 nos artefatos de planejamento | ☑ |
| 2 | ADRs 0037/0038 estão **aprovados** (não “proposto”) e alinhados a D-7 | ☑ |
| 3 | Tasks de código W1+ bloqueadas até autorização explícita de wave | ☑ |
| 4 | Rastreabilidade Constitution / ADR-0036 → 0037 explícita | ☑ |
| 5 | Separação simulador (opcional) vs hardware (principal) nos SC | ☑ |
| 6 | Firewall/nftables **não** autorizados por este pacote (D-7-11) | ☑ |
| 7 | WIP LLM/demo **fora** desta branch (D-7-12) | ☑ |
| 8 | Contratos: rota nova ⇒ célula matriz (regra escrita) | ☑ |
| 9 | D-7-05 B refletido (bridge-vlan; não só `/interface/vlan`) | ☑ |
| 10 | Meta D-7-04 (3 idas + 1 rollback) em plan/quickstart/test-plan | ☑ |
| 11 | Fase B leitura: SC-134-R ≠ SC-134; checklist `fase-b-leitura.md` referenciado | ☑ (docs 2026-09-17) |

Gates pós-implementação (lembrete, não deste W0): typecheck, lint, unit fatia,
isolamento, gitleaks, coverage antes de merge; E2E leitura só com auth leitura;
E2E HW escrita só com SC-134-R + confirmação escrita.
