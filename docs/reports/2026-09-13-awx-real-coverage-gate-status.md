# Status coverage:gate (T1065/T1072) — 2026-09-13

## Verdict
**coverage:gate NÃO começou.** Subagente parou; parent deve rodar.

## O que rodou
| Ação | Exit | Resultado |
|------|------|-----------|
| `bash deploy/scripts/sync-to-validation-vm.sh` | **0** | Sync OK → `ubuntu@10.0.64.10:~/netops` |
| `df -h /` (VM) | **0** | 87G, 69G used, **14G free, 84%** — sem ENOSPC |
| Precheck `docker system df` + compose ps | **interrompido/hang** | SSH local PID 13435 morto após ~225s sem saída |
| Wait por vitest isolamento (automacao-*-isolation) | **interrompido pelo usuário** | ~11 min; não concluiu o wait |
| `pnpm --filter web coverage:gate` | **não executado** | `NO_COVERAGE_GATE` na VM |

## Estado observado na VM (antes do stop)
- Disco: 84%, 14G livres
- AWX lab UP (não derrubado): `compose-awx-lab-api-1`, sims iosxe/fortios (~13 min)
- Vitest concorrente (~4–5 min): isolation suite automacao (rls/isolation/execute/corte-b/rollback) — Testcontainers ativos
- Sem log em `/tmp/netops-coverage`

## T1072
**Não fecha** — coverage:gate sem evidência.

## Não feito
- Sem commit, prune, firewall, down do AWX.
