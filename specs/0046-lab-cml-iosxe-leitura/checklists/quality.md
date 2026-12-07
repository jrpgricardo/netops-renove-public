# Checklist — Quality (0046 CML / IOS-XE leitura)

**Data**: 2026-09-20 · **W0** especificação formal

| # | Critério de qualidade | OK? |
|---|----------------------|-----|
| 1 | Nenhum segredo/JWT/IP de bancada nos artefatos | ☑ |
| 2 | SC-CML-R ≠ SC-134 / SC-134-R / SC-119 / SC-FTG-R | ☑ |
| 3 | Controller CML ≠ nó IOS-XE ≠ Forti appliance | ☑ |
| 4 | Tasks I/O bloqueadas até alias; código paralelo OK | ☑ |
| 5 | Allowlist PROPOSED — sem auto-apply | ☑ |
| 6 | Contratos: rota nova ⇒ célula matriz (regra escrita) | ☑ |
| 7 | Evidência permanece PENDING_AUTH (sem pass inventado) | ☑ |
| 8 | Licença/topologia/inventário CML **não** inventados | ☑ |
| 9 | F2 write explícito fora; B-037-E3 **PENDING_OFFLINE** (não bloqueia F1 docs/código) | ☑ |
| 10 | ADRs 0016/0019/0020/0021/0034/0036 citados | ☑ |

Gates pós-implementação (lembrete): typecheck, lint, unit fatia, isolamento, gitleaks;
E2E leitura só com auth + alias; sem SC-119 em F1.
