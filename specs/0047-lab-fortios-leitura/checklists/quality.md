# Checklist — Quality (0047 FortiOS leitura)

**Data**: 2026-09-20 · **W0** especificação formal

| # | Critério de qualidade | OK? |
|---|----------------------|-----|
| 1 | Nenhum token/PEM/IP de bancada nos artefatos | ☑ |
| 2 | SC-FTG-R ≠ SC-134 / SC-134-R / SC-119 / SC-CML-R | ☑ |
| 3 | `.86` documentada como appliance FortiOS | ☑ |
| 4 | Tasks I/O bloqueadas até alias; código paralelo OK | ☑ |
| 5 | Allowlist PROPOSED — sem auto-apply | ☑ |
| 6 | Contratos: rota nova ⇒ célula matriz | ☑ |
| 7 | Evidência permanece PENDING_AUTH | ☑ |
| 8 | VDOM/licença/inventário **não** inventados | ☑ |
| 9 | F2 fora; B-037-E3 **PENDING_OFFLINE** (não bloqueia F1 docs/código) | ☑ |
| 10 | ADRs 0016/0019/0020/0021/0034/0036 citados | ☑ |
| 11 | D-F-04: cofre nunca na `.86` | ☑ |

Gates pós-impl: typecheck, lint, unit fatia, isolamento, gitleaks; E2E leitura só com auth+alias.
