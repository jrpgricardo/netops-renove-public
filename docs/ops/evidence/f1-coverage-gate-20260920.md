# F1 — coverage:gate (2026-09-20)

**VM:** `netops-integration`  
**Checkout:** worktree limpo `/opt/netops/worktrees/f1-coverage` @ `c8e2769` (retomada pós-reboot)  
**Resultado:** **pass** (`EXIT:0`)

## Execução

| Item | Valor |
|------|--------|
| Comando | `pnpm --filter web coverage:gate` |
| Sync | git bundle local desde `lab-a` (sem push/pull remoto) |
| Parallelismo | **não** simultâneo com E2E `.81` |
| Retomada | após reboot lab — reexecutado 2026-09-20 ~22:51–22:55 UTC |

## Resultado sanitizado

| Métrica | Valor |
|---------|--------|
| Exit | 0 |
| Tip confirmado | `c8e2769` |

Pisos de módulo (amostra): `lib/devices` ≥90%; `lib/scope` 100%; `lib/rbac` ≥90%; `lib/vault` ≥99%.

## Proibido neste arquivo

Dumps de cobertura brutos, segredos, IPs além do inventário oficial.
